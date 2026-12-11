import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBridge, type AllDeps } from './bridge.js';
import { labelledImages } from './mcp-client.js';
import { listBrollFolder, thumbnailPaths } from './routes-broll.js';
import type { ToolCaller, ToolOutcome } from './tool-port.js';
import { createWorkFiles } from './work-files.js';

interface Call {
  name: string;
  args: Record<string, unknown>;
  signal: AbortSignal | undefined;
}

function fakeTools(replies: Record<string, Partial<ToolOutcome>>) {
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
  home = await mkdtemp(join(tmpdir(), 'studio-features-'));
  await mkdir(join(home, '.work', 'an-1'), { recursive: true });
  await mkdir(join(home, '.work', 'an-2'), { recursive: true });
  await writeFile(
    join(home, '.work', 'an-2', 'plan-p2.json'),
    JSON.stringify({ version: 1, id: 'p2' }),
  );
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
  return { base: `http://127.0.0.1:${String(port)}`, files };
}

const post = async (url: string, body: unknown) =>
  (await (await fetch(url, { method: 'POST', body: JSON.stringify(body) })).json()) as Record<
    string,
    unknown
  >;
const get = async (url: string) => (await (await fetch(url)).json()) as Record<string, unknown>;

describe('labelled images', () => {
  it('labels each picture with the text just before it', () => {
    const images = labelledImages([
      { type: 'text', text: 'b2a. openverse:1' },
      { type: 'image', data: 'AA', mimeType: 'image/jpeg' },
      { type: 'image', data: 'BB', mimeType: 'image/png' },
    ]);
    expect(images).toEqual([
      { data: 'AA', mimeType: 'image/jpeg', label: 'b2a. openverse:1' },
      { data: 'BB', mimeType: 'image/png' },
    ]);
  });
});

describe('B-roll routes', () => {
  it('plans, then sources with pictures as data URLs and their labels', async () => {
    const { tools, calls } = fakeTools({
      plan_broll: { structured: { planBrollId: 'bp-1', beats: [] } },
      source_broll: {
        structured: { beats: [], commands: [], picks: [] },
        images: [{ data: 'AA', mimeType: 'image/jpeg', label: 'b2a. ov:1' }],
      },
    });
    const { base } = await start(tools);
    expect(
      await post(`${base}/api/broll/plan`, {
        analysisId: 'an-1',
        planId: 'p1',
        cadence: 'dense',
        junk: 1,
      }),
    ).toMatchObject({
      ok: true,
      planBrollId: 'bp-1',
    });
    expect(calls[0]?.args).toEqual({ analysisId: 'an-1', planId: 'p1', cadence: 'dense' });
    const sourced = await post(`${base}/api/broll/source`, {
      planBrollId: 'bp-1',
      approve: [{ id: 'b2' }],
    });
    expect(sourced['images']).toEqual([{ src: 'data:image/jpeg;base64,AA', label: 'b2a. ov:1' }]);
    expect(calls[1]?.args).toEqual({ planBrollId: 'bp-1', approve: [{ id: 'b2' }] });
    expect(calls[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('passes get, find and check through with only their own arguments', async () => {
    const { tools, calls } = fakeTools({
      get_broll: { structured: { commands: [{ op: 'add_visual' }] } },
    });
    const { base } = await start(tools);
    const got = await post(`${base}/api/broll/get`, {
      picks: [{ id: 'ov:1' }],
      planId: 'p1',
      analysisId: 'an-1',
    });
    expect(got['commands']).toEqual([{ op: 'add_visual' }]);
    await post(`${base}/api/broll/find`, {
      analysisId: 'an-1',
      searches: [{ query: 'q' }],
      perMoment: 5,
    });
    await post(`${base}/api/broll/check`, { planId: 'p1', jobId: 'j1', other: true });
    expect(calls.map((c) => c.name)).toEqual(['get_broll', 'find_broll', 'check_broll']);
    expect(calls[1]?.args).toEqual({
      analysisId: 'an-1',
      searches: [{ query: 'q' }],
      perMoment: 5,
    });
    expect(calls[2]?.args).toEqual({ planId: 'p1', jobId: 'j1' });
  });

  it('refuses a plan request without an analysis', async () => {
    const { base } = await start(fakeTools({}).tools);
    const res = await fetch(`${base}/api/broll/plan`, { method: 'POST', body: '{}' });
    expect(res.status).toBe(400);
  });

  it('lists the B-roll folder two levels deep and lets the player stream it', async () => {
    const dir = join(home, 'mine');
    await mkdir(join(dir, 'city', 'night', 'deeper'), { recursive: true });
    await writeFile(join(dir, 'a.jpg'), '');
    await writeFile(join(dir, 'city', 'b.MOV'), '');
    await writeFile(join(dir, 'city', 'night', 'c.png'), '');
    await writeFile(join(dir, 'city', 'night', 'deeper', 'd.png'), '');
    await writeFile(join(dir, 'notes.txt'), '');
    await writeFile(join(dir, '.hidden.jpg'), '');
    expect((await listBrollFolder(dir)).map((f) => [f.id, f.video])).toEqual([
      ['folder:a.jpg', false],
      ['folder:city/b.MOV', true],
      ['folder:city/night/c.png', false],
    ]);
    const outside = await mkdtemp(join(tmpdir(), 'studio-broll-'));
    await writeFile(join(outside, 'x.webp'), '');
    const { base, files } = await start(fakeTools({}).tools, { brollDir: outside });
    const body = await get(`${base}/api/broll/folder`);
    expect(body['dir']).toBe(outside);
    expect(files.isServable(join(outside, 'x.webp'))).toBe(true);
    expect(await listBrollFolder(join(home, 'missing'))).toEqual([]);
  });

  it('asks find_footage for shots and lets the player show their thumbnails', async () => {
    const thumb = join(home, 'shot-0.jpg');
    await writeFile(thumb, 'jpeg');
    const shots = [{ id: 'shot:t.mp4#0', thumbnail: thumb }, { id: 'shot:t.mp4#5000' }];
    const { tools, calls } = fakeTools({
      find_footage: { structured: { files: [{ file: 't.mp4', shots }], pending: [] } },
    });
    const { base, files } = await start(tools);
    const res = await fetch(`${base}/api/broll/footage`, {
      method: 'POST',
      body: JSON.stringify({ lengthMs: 2000, other: 1 }),
    });
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['ok']).toBe(true);
    expect(calls[0]).toMatchObject({ name: 'find_footage', args: { lengthMs: 2000, previews: 0 } });
    expect(files.isServable(thumb)).toBe(true);
    expect(thumbnailPaths('nope')).toEqual([]);
  });
});

describe('feature routes', () => {
  it('passes brand words through', async () => {
    const { tools, calls } = fakeTools({
      brand_vocabulary: { structured: { terms: [{ term: 'Vidu' }] } },
    });
    const { base } = await start(tools);
    const body = await post(`${base}/api/brand-vocabulary`, { add: [{ term: 'Vidu' }], x: 1 });
    expect(body['terms']).toEqual([{ term: 'Vidu' }]);
    expect(calls[0]?.args).toEqual({ add: [{ term: 'Vidu' }] });
  });

  it('finds clips, and opens one on the analysis its cut lives on', async () => {
    const { tools, calls } = fakeTools({
      find_clips: { structured: { clips: [{ id: 'c0-9', score: 77 }] } },
      clip_to_plan: { structured: { planId: 'p2', cut: { analysisId: 'an-2' }, warnings: [] } },
    });
    const { base } = await start(tools);
    const found = await post(`${base}/api/clips/find`, { analysisId: 'an-1', length: 'auto' });
    expect(found['clips']).toEqual([{ id: 'c0-9', score: 77 }]);
    expect(calls[0]?.signal).toBeInstanceOf(AbortSignal);
    const opened = await post(`${base}/api/clips/plan`, {
      analysisId: 'an-1',
      clipId: 'c0-9',
      canvases: ['9:16'],
      cover: true,
    });
    expect(opened).toMatchObject({ ok: true, planAnalysis: 'an-2', plan: { id: 'p2' } });
    expect(calls[1]?.args).toEqual({
      analysisId: 'an-1',
      clipId: 'c0-9',
      canvases: ['9:16'],
      cover: true,
    });
  });

  it('reads cut notes, or null when analyze wrote none', async () => {
    const notes = { takes: [], restarts: [], tighten: [] };
    await writeFile(join(home, '.work', 'an-1', 'cut-notes.json'), JSON.stringify(notes));
    const { base } = await start(fakeTools({}).tools);
    expect(await get(`${base}/api/cut-notes/an-1`)).toEqual({ ok: true, notes });
    expect(await get(`${base}/api/cut-notes/an-2`)).toEqual({ ok: true, notes: null });
  });

  it('remembers render options per clip and refuses a bad id', async () => {
    const saved = new Map<string, unknown>();
    const settings = {
      read: (rel: string) => Promise.resolve(saved.get(rel)),
      write: (rel: string, value: unknown) => {
        saved.set(rel, value);
        return Promise.resolve();
      },
    };
    const { base } = await start(fakeTools({}).tools, { settings });
    expect(await get(`${base}/api/render-options/an-1`)).toEqual({ ok: true, options: {} });
    await post(`${base}/api/render-options/an-1`, { options: { emojis: 'auto' } });
    expect(saved.get('render-options/an-1.json')).toEqual({ emojis: 'auto' });
    expect(await get(`${base}/api/render-options/an-1`)).toEqual({
      ok: true,
      options: { emojis: 'auto' },
    });
    const bad = await fetch(`${base}/api/render-options/an-1`, {
      method: 'POST',
      body: '{"options":[1]}',
    });
    expect(bad.status).toBe(400);
    expect((await fetch(`${base}/api/render-options/a%20b`)).status).toBe(400);
  });

  it('sends only known render options with a render', async () => {
    const { tools, calls } = fakeTools({ render: { structured: { jobId: 'j1' } } });
    const { base } = await start(tools);
    await post(`${base}/api/render`, {
      planId: 'p1',
      force: true,
      options: {
        enhanceAudio: 'standard',
        censor: { mode: 'bleep' },
        colourStrength: 0.5,
        evil: 1,
      },
    });
    expect(calls[0]?.args).toEqual({
      planId: 'p1',
      force: true,
      enhanceAudio: 'standard',
      censor: { mode: 'bleep' },
      colourStrength: 0.5,
    });
  });

  it('plays only sounds named in the kit index, and serves caption presets', async () => {
    const sfxDir = join(home, 'sfx');
    const stylesDir = join(home, 'styles');
    await mkdir(sfxDir, { recursive: true });
    await mkdir(join(stylesDir, 'mural'), { recursive: true });
    await writeFile(
      join(sfxDir, 'index.json'),
      JSON.stringify({ assets: [{ id: 'whoosh-1', file: 'whoosh-1.wav' }] }),
    );
    await writeFile(join(sfxDir, 'whoosh-1.wav'), Buffer.from('RIFF'));
    await writeFile(
      join(stylesDir, 'mural', 'captions.json'),
      JSON.stringify({ presets: { classic: {} } }),
    );
    const { base } = await start(fakeTools({}).tools, { sfxDir, stylesDir });
    const ok = await fetch(`${base}/api/sfx/whoosh-1`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('audio/wav');
    expect((await fetch(`${base}/api/sfx/nope`)).status).toBe(404);
    expect(await get(`${base}/api/style/mural/captions`)).toEqual({
      ok: true,
      captions: { presets: { classic: {} } },
    });
    expect((await fetch(`${base}/api/style/other/captions`)).status).toBe(404);
    expect((await fetch(`${base}/api/style/mural/fonts/captions.json`)).status).toBe(400);
  });
});
