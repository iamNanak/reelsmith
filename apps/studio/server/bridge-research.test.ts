import { mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBridge, type AllDeps } from './bridge.js';
import type { ToolCaller, ToolOutcome } from './tool-port.js';
import { createWorkFiles } from './work-files.js';

interface Call {
  name: string;
  args: Record<string, unknown>;
  signal: AbortSignal | undefined;
}

function fakeTools(replies: Record<string, Partial<ToolOutcome>> = {}) {
  const calls: Call[] = [];
  const tools: ToolCaller = {
    call: (name, args, signal) => {
      calls.push({ name, args, signal });
      return Promise.resolve({
        text: '',
        structured: {},
        isError: false,
        images: [],
        ...replies[name],
      });
    },
  };
  return { tools, calls };
}

let server: Server | undefined;
let home = '';

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'studio-research-'));
});

afterEach(() => {
  server?.close();
  server = undefined;
});

async function start(tools: ToolCaller, extra: Partial<AllDeps> = {}) {
  const files = createWorkFiles(home);
  const bridge = createBridge({ tools, files, pollMs: 1, ...extra });
  server = createServer((req, res) => {
    void bridge(req, res).then((handled) => {
      if (!handled) res.writeHead(418).end();
    });
  });
  await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${String(port)}/api/broll/research`, files };
}

const post = async (url: string, body: unknown) => {
  const res = await fetch(url, { method: 'POST', body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

describe('B-roll research routes', () => {
  it('starts research with only its own arguments', async () => {
    const { tools, calls } = fakeTools({
      research_broll: { structured: { researchId: 'rr-1', beats: [], tasks: [] } },
    });
    const { base } = await start(tools);
    const got = await post(base, {
      analysisId: 'an-1',
      planId: 'p1',
      topic: 'AI film',
      subjects: ['Vidu'],
      junk: true,
    });
    expect(got.body).toMatchObject({ ok: true, researchId: 'rr-1' });
    expect(calls[0]).toMatchObject({
      name: 'research_broll',
      args: { analysisId: 'an-1', planId: 'p1', topic: 'AI film', subjects: ['Vidu'] },
    });
  });

  it('refuses research without a topic', async () => {
    const { base } = await start(fakeTools().tools);
    expect((await post(base, { analysisId: 'an-1' })).status).toBe(400);
  });

  it('logs candidates and checks windows with their stills', async () => {
    const { tools, calls } = fakeTools({
      log_broll_candidate: { structured: { candidates: [{ id: 'c1' }] } },
      check_broll_window: {
        structured: { windows: [{ id: 'w1', verdict: 'needs-eyes' }] },
        images: [{ data: 'AA', mimeType: 'image/jpeg', label: 'w1 first (0 ms in the file)' }],
      },
    });
    const { base } = await start(tools);
    const candidate = { beat: 'r1', platform: 'file', source: 'folder:a.mp4' };
    const logged = await post(`${base}/candidates`, {
      researchId: 'rr-1',
      candidates: [candidate],
    });
    expect(logged.body['candidates']).toEqual([{ id: 'c1' }]);
    expect(calls[0]?.args).toEqual({ researchId: 'rr-1', candidates: [candidate] });
    const windows = [{ candidate: 'c1', beat: 'r1', inSec: 1, outSec: 3 }];
    const checked = await post(`${base}/check`, { researchId: 'rr-1', windows, x: 1 });
    expect(checked.body['images']).toEqual([
      { src: 'data:image/jpeg;base64,AA', label: 'w1 first (0 ms in the file)' },
    ]);
    expect(calls[1]?.args).toEqual({ researchId: 'rr-1', windows });
    expect(calls[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('plans a download list and needs its token to download', async () => {
    const { tools, calls } = fakeTools({
      plan_broll_download: { structured: { approval: { token: 'ok-1', items: [] } } },
      download_broll: { structured: { done: [], left: [], commands: [['yt-dlp', 'x']] } },
    });
    const { base } = await start(tools);
    await post(`${base}/download-plan`, { researchId: 'rr-1', kind: 'proxy', candidates: ['c1'] });
    expect(calls[0]?.args).toEqual({ researchId: 'rr-1', kind: 'proxy', candidates: ['c1'] });
    expect((await post(`${base}/download`, { researchId: 'rr-1' })).status).toBe(400);
    const dry = await post(`${base}/download`, {
      researchId: 'rr-1',
      approvalToken: 'ok-1',
      dryRun: true,
    });
    expect(dry.body['commands']).toEqual([['yt-dlp', 'x']]);
    await post(`${base}/download`, { researchId: 'rr-1', approvalToken: 'ok-1', dryRun: 'yes' });
    expect(calls.slice(1).map((c) => c.args)).toEqual([
      { researchId: 'rr-1', approvalToken: 'ok-1', dryRun: true },
      { researchId: 'rr-1', approvalToken: 'ok-1', dryRun: false },
    ]);
    expect(calls[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('passes a missing downloader through as an error answer', async () => {
    const error = { code: 'BROLL_DOWNLOADER_MISSING', message: 'yt-dlp is not installed' };
    const { tools } = fakeTools({ download_broll: { isError: true, structured: { error } } });
    const { base } = await start(tools);
    const got = await post(`${base}/download`, { researchId: 'rr-1', approvalToken: 'ok-1' });
    expect(got.body).toMatchObject({ ok: false, error });
  });

  it('places windows and writes credits the player may open', async () => {
    const path = join(home, 'out', 'reel credits.txt');
    const { tools, calls } = fakeTools({
      place_broll_windows: { structured: { commands: [{ op: 'add_visual' }] } },
      write_broll_credits: { structured: { path, text: 'credits' } },
    });
    const { base, files } = await start(tools);
    const placed = await post(`${base}/place`, { researchId: 'rr-1', planId: 'p1' });
    expect(placed.body['commands']).toEqual([{ op: 'add_visual' }]);
    await post(`${base}/credits`, { researchId: 'rr-1', jobId: 'j1', outDir: '/etc' });
    expect(calls.map((c) => c.args)).toEqual([
      { researchId: 'rr-1', planId: 'p1' },
      { researchId: 'rr-1', jobId: 'j1' },
    ]);
    expect(files.isServable(path)).toBe(true);
  });
});

describe('saved research', () => {
  const save = async (id: string, record: Record<string, unknown>, ageSec: number) => {
    const dir = join(home, '.work', 'broll-research');
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${id}.json`);
    await writeFile(path, JSON.stringify({ id, ...record }));
    const at = new Date(Date.now() - ageSec * 1000);
    await utimes(path, at, at);
  };

  it('finds the clip’s newest record and lets its folder files play', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'studio-folder-'));
    const mine = join(folder, 'a.mp4');
    const candidates = [
      { platform: 'file', source: mine },
      { platform: 'file', source: '/etc/passwd' },
    ];
    await save('rr-000000000001', { analysisId: 'an-1', topic: 'old' }, 60);
    await save('rr-000000000002', { analysisId: 'an-1', topic: 'new', candidates }, 5);
    await save('rr-000000000003', { analysisId: 'an-2', topic: 'other' }, 1);
    const { base, files } = await start(fakeTools().tools, { brollDir: folder });
    const got = (await (await fetch(`${base}/an-1`)).json()) as Record<string, unknown>;
    expect(got['record']).toMatchObject({ id: 'rr-000000000002', topic: 'new' });
    expect(files.isServable(mine)).toBe(true);
    expect(files.isServable('/etc/passwd')).toBe(false);
    const named = (await (await fetch(`${base}/an-1?id=rr-000000000001`)).json()) as Record<
      string,
      unknown
    >;
    expect(named['record']).toMatchObject({ topic: 'old' });
    const other = (await (await fetch(`${base}/an-1?id=rr-000000000003`)).json()) as Record<
      string,
      unknown
    >;
    expect(other['record']).toMatchObject({ topic: 'new' });
  });

  it('answers null when the clip has no research yet', async () => {
    const { base } = await start(fakeTools().tools);
    const got = (await (await fetch(`${base}/an-9`)).json()) as Record<string, unknown>;
    expect(got).toEqual({ ok: true, record: null });
    expect((await fetch(`${base}/..%2Fx`)).status).toBe(400);
  });
});
