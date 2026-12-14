import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBridge } from './bridge.js';
import type { ToolCaller, ToolOutcome } from './tool-port.js';
import { createWorkFiles } from './work-files.js';

type Reply = Partial<ToolOutcome> | ((args: Record<string, unknown>) => Partial<ToolOutcome>);

/** A fake MCP client: canned answers per tool, every call recorded. */
function fakeTools(replies: Record<string, Reply[]>) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const tools: ToolCaller = {
    call: (name, args) => {
      calls.push({ name, args });
      const queue = replies[name] ?? [];
      const next = queue.length > 1 ? queue.shift() : queue[0];
      const reply = typeof next === 'function' ? next(args) : (next ?? {});
      return Promise.resolve({ text: '', structured: {}, isError: false, images: [], ...reply });
    },
  };
  return { tools, calls };
}

let server: Server | undefined;
let home = '';

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'studio-bridge-'));
  await mkdir(join(home, '.work', 'an-1'), { recursive: true });
  await writeFile(
    join(home, '.work', 'an-1', 'analysis.json'),
    JSON.stringify({ analysis: { id: 'an-1', media: { path: '/clips/take.mov' } } }),
  );
  await writeFile(join(home, '.work', 'an-1', 'plan-abc.json'), JSON.stringify({ version: 1 }));
  await writeFile(join(home, 'take1.mp4'), Buffer.from('0123456789'));
});

afterEach(() => {
  server?.close();
  server = undefined;
});

async function start(tools: ToolCaller) {
  const files = createWorkFiles(home);
  const bridge = createBridge({ tools, files, pollMs: 1 });
  server = createServer((req, res) => {
    void bridge(req, res).then((handled) => {
      if (!handled) res.writeHead(418).end();
    });
  });
  await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${String(port)}`, files };
}

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', body: JSON.stringify(body) });

describe('bridge', () => {
  it('opens a clip with analyze and lets the player stream it', async () => {
    const { tools, calls } = fakeTools({ analyze: [{ structured: { analysisId: 'an-1' } }] });
    const { base, files } = await start(tools);
    const body = (await (await post(`${base}/api/open`, { path: '/clips/take.mov' })).json()) as {
      analysisId: string;
      ok: boolean;
    };
    expect(body).toMatchObject({ ok: true, analysisId: 'an-1' });
    expect(calls[0]).toEqual({ name: 'analyze', args: { clipPath: '/clips/take.mov' } });
    expect(files.isServable('/clips/take.mov')).toBe(true);
    expect(files.isServable('/etc/passwd')).toBe(false);
  });

  it('opens a link: passes url, from and to, and allows the saved file', async () => {
    const { tools, calls } = fakeTools({
      download_video: [{ structured: { state: 'succeeded', path: '/src/youtube/abc.mp4' } }],
    });
    const { base, files } = await start(tools);
    const res = await post(`${base}/api/open-link`, {
      url: 'https://youtu.be/abc',
      from: '1:00',
      extra: 1,
    });
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true, path: '/src/youtube/abc.mp4' });
    expect(calls[0]).toEqual({
      name: 'download_video',
      args: { url: 'https://youtu.be/abc', from: '1:00' },
    });
    expect(files.isServable('/src/youtube/abc.mp4')).toBe(true);
  });

  it('a queued link has no file to allow yet', async () => {
    const { tools } = fakeTools({
      download_video: [{ structured: { state: 'running', jobId: 'dj-1' } }],
    });
    const { base } = await start(tools);
    const res = await post(`${base}/api/open-link`, { url: 'https://youtu.be/abc' });
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true, jobId: 'dj-1' });
  });

  it('refuses a link request without a url, and passes a tool error through', async () => {
    const error = { code: 'DOWNLOADER_MISSING', message: 'no yt-dlp' };
    const { tools } = fakeTools({
      download_video: [{ isError: true, structured: { error } }],
    });
    const { base } = await start(tools);
    expect((await post(`${base}/api/open-link`, {})).status).toBe(400);
    const body = (await (
      await post(`${base}/api/open-link`, { url: 'https://youtu.be/x' })
    ).json()) as Record<string, unknown>;
    expect(body).toMatchObject({ ok: false, error });
  });

  it('reads the saved analysis', async () => {
    const { base } = await start(fakeTools({}).tools);
    const body = (await (await fetch(`${base}/api/analysis/an-1`)).json()) as {
      analysis: { id: string };
    };
    expect(body.analysis.id).toBe('an-1');
  });

  it('returns the clip history, empty when there is none', async () => {
    await writeFile(
      join(home, '.work', 'an-1', 'revisions.json'),
      JSON.stringify({ version: 1, entries: [{ planId: 'pl-abc', description: 'x' }], cursor: 0 }),
    );
    await mkdir(join(home, '.work', 'an-2'));
    const { base } = await start(fakeTools({}).tools);
    expect(await (await fetch(`${base}/api/history/an-1`)).json()).toMatchObject({
      cursor: 0,
      entries: [{ planId: 'pl-abc' }],
    });
    expect(await (await fetch(`${base}/api/history/an-2`)).json()).toMatchObject({
      entries: [],
      cursor: -1,
    });
  });

  it('revises a plan and returns the new saved plan', async () => {
    const { tools, calls } = fakeTools({ revise: [{ structured: { planId: 'pl-abc' } }] });
    const { base } = await start(tools);
    const commands = [{ op: 'remove_cut', id: 'cut-1' }];
    const res = await post(`${base}/api/revise`, { analysisId: 'an-1', planId: 'pl-x', commands });
    expect(await res.json()).toMatchObject({ ok: true, planId: 'pl-abc', plan: { version: 1 } });
    expect(calls[0]).toEqual({ name: 'revise', args: { planId: 'pl-x', commands } });
  });

  it('passes plan_edit issues through without loading a plan', async () => {
    const issues = [{ severity: 'error', code: 'X', path: 'cuts[0]', message: 'bad' }];
    const { tools } = fakeTools({ plan_edit: [{ isError: true, structured: { issues } }] });
    const { base } = await start(tools);
    const res = await post(`${base}/api/plan`, { analysisId: 'an-1', plan: {} });
    expect(await res.json()).toMatchObject({ ok: false, issues });
  });

  it('undo and redo call their tools with the current planId', async () => {
    const { tools, calls } = fakeTools({
      undo: [{ structured: { planId: 'pl-abc' } }],
      redo: [{ structured: { planId: 'pl-abc' } }],
    });
    const { base } = await start(tools);
    await post(`${base}/api/undo`, { analysisId: 'an-1', planId: 'pl-2' });
    await post(`${base}/api/redo`, { analysisId: 'an-1', planId: 'pl-abc' });
    expect(calls.map((c) => [c.name, c.args['planId']])).toEqual([
      ['undo', 'pl-2'],
      ['redo', 'pl-abc'],
    ]);
  });

  it('streams job progress as server-sent events until the job ends', async () => {
    const status = (state: string, stage: string, percent: number) => ({
      structured: { state, stage, percent },
    });
    const { tools } = fakeTools({
      job_status: [
        status('running', 'render', 10),
        status('running', 'render', 10),
        status('running', 'encode', 60),
        status('succeeded', 'done', 100),
      ],
    });
    const { base } = await start(tools);
    const text = await (await fetch(`${base}/api/jobs/job-1/events`)).text();
    const events = text
      .trim()
      .split('\n\n')
      .map((block) => block.split('\n')[0]);
    expect(events).toEqual(['event: progress', 'event: progress', 'event: done']);
    expect(text).toContain('"percent":60');
  });

  it('cancels a job through job_status', async () => {
    const { tools, calls } = fakeTools({ job_status: [{ structured: { state: 'cancelled' } }] });
    const { base } = await start(tools);
    await post(`${base}/api/jobs/job-9/cancel`, {});
    expect(calls[0]).toEqual({ name: 'job_status', args: { jobId: 'job-9', cancel: true } });
  });

  it('returns look images as data URLs', async () => {
    const { tools } = fakeTools({
      look: [{ images: [{ data: 'AAAA', mimeType: 'image/jpeg' }], structured: { frames: [] } }],
    });
    const { base } = await start(tools);
    const body = (await (await post(`${base}/api/look`, { jobId: 'j', atMs: [0] })).json()) as {
      images: string[];
    };
    expect(body.images).toEqual(['data:image/jpeg;base64,AAAA']);
  });

  it('serves a render with HTTP Range and refuses files outside the folder', async () => {
    const { base } = await start(fakeTools({}).tools);
    const path = encodeURIComponent(join(home, 'take1.mp4'));
    const res = await fetch(`${base}/api/media?path=${path}`, { headers: { range: 'bytes=2-5' } });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(await res.text()).toBe('2345');
    const outside = await fetch(`${base}/api/media?path=${encodeURIComponent('/etc/hosts')}`);
    expect(outside.status).toBe(403);
  });

  it('answers 404 for an unknown route and 400 for a bad body', async () => {
    const { base } = await start(fakeTools({}).tools);
    expect((await fetch(`${base}/api/nope`)).status).toBe(404);
    const bad = await fetch(`${base}/api/revise`, { method: 'POST', body: '{nope' });
    expect(bad.status).toBe(400);
    expect((await post(`${base}/api/revise`, { planId: 'p' })).status).toBe(400);
  });

  it('passes non-api requests on', async () => {
    const { base } = await start(fakeTools({}).tools);
    expect((await fetch(`${base}/index.html`)).status).toBe(418);
  });
});
