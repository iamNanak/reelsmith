import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { engineError, err, type EngineError } from '@reelsmith/schema';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createFakeVideoFetcher,
  type FakeVideoFetcherOptions,
} from '../../src/adapters/fakes/fake-video-fetcher.adapter.js';
import { createNodeFileInspector } from '../../src/adapters/node-file-inspector.adapter.js';
import type { VideoFetcher } from '../../src/ports/video-fetcher.port.js';
import { fakeLength } from '../unit/download-video-setup.js';
import { startHarness, untilDone, type Harness } from '../harness.js';

const URL = 'https://youtu.be/dY7Gt90_O98';
let h: Harness | undefined;

afterEach(async () => {
  await h?.close();
  h = undefined;
});

interface Setup {
  readonly fetcher?: FakeVideoFetcherOptions;
  readonly fetcherOverride?: VideoFetcher;
  readonly waitMs?: number;
  readonly freeBytes?: number;
  readonly lengthMs?: number;
}

function diskOverride(freeBytes: number | undefined) {
  if (freeBytes === undefined) return {};
  return { files: { ...createNodeFileInspector(), freeBytes: () => Promise.resolve(freeBytes) } };
}

async function harness(s: Setup = {}): Promise<Harness> {
  h = await startHarness({
    ...(s.waitMs === undefined ? {} : { waitMs: s.waitMs }),
    overrides: {
      videoFetcher: s.fetcherOverride ?? createFakeVideoFetcher(s.fetcher),
      clipInspector: fakeLength(s.lengthMs ?? 343_000),
      ...diskOverride(s.freeBytes),
    },
  });
  return h;
}

async function sources(t: Harness): Promise<string[]> {
  return readdir(join(t.home, 'sources', 'youtube')).catch(() => []);
}

/** A fetcher whose download waits until it is cancelled, leaving a partial file behind. */
function hangingFetcher(): VideoFetcher {
  const base = createFakeVideoFetcher();
  const cancelled = () => err(engineError('ABORTED', 'The download was cancelled.'));
  return {
    ...base,
    download: async (req, opts) => {
      await mkdir(req.folder, { recursive: true });
      await writeFile(join(req.folder, `${req.videoId}.mp4.part`), 'partial');
      const signal = opts?.signal;
      if (signal === undefined || signal.aborted) return cancelled();
      await new Promise<void>((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
      });
      return cancelled();
    },
  };
}

describe('download_video description and inputs', () => {
  it('is registered with the YouTube-only description and bounded inputs', async () => {
    const t = await harness();
    const tool = (await t.client.listTools()).tools.find((x) => x.name === 'download_video');
    if (tool === undefined) throw new Error('download_video is not registered');
    const text = tool.description ?? '';
    expect(text).toMatch(/^Download a YouTube video with the user's own yt-dlp/u);
    expect(text).toMatch(/never uses browser cookies/u);
    expect(text).toMatch(/Waits up to about 40 s/u);
    expect(text).toMatch(/analyze with the returned path/u);
    expect(text).toMatch(/find_clips/u);
    expect(tool.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    const props = (tool.inputSchema.properties ?? {}) as Record<string, { description?: string }>;
    for (const name of ['url', 'from', 'to']) expect(props[name]?.description).toBeTruthy();
  });
});

describe('download_video happy path', () => {
  it('downloads inside the wait: path first, then facts, then next: analyze', async () => {
    const t = await harness();
    const r = await t.call('download_video', { url: URL });
    expect(r.isError).toBe(false);
    const path = join(t.home, 'sources', 'youtube', 'dY7Gt90_O98.mp4');
    expect(r.text.split('\n')[0]).toMatch(/^jobId: dl-/u);
    expect(r.text).toContain(`saved: ${path}`);
    expect(r.text).toContain('title: Test video (Test channel), 343 s');
    expect(r.text.split('\n').at(-1)).toBe(`next: analyze {clipPath: "${path}"}, then find_clips`);
    expect(r.structured).toMatchObject({
      state: 'succeeded',
      path,
      videoId: 'dY7Gt90_O98',
      title: 'Test video',
      channel: 'Test channel',
      durationMs: 343_000,
      warnings: [],
    });
    expect(typeof r.structured['jobId']).toBe('string');
    expect(await sources(t)).toEqual(['dY7Gt90_O98.mp4', 'dY7Gt90_O98.mp4.json']);
  });

  it('a part: range, licence and the credit line are in the reply', async () => {
    const t = await harness({
      fetcher: { info: { licence: 'Creative Commons Attribution license (reuse allowed)' } },
      lengthMs: 30_000,
    });
    const r = await t.call('download_video', { url: URL, from: '1:10', to: 100 });
    expect(r.isError).toBe(false);
    expect(r.text).toContain('range: 1:10 to 1:40');
    expect(r.text).toContain('licence: Creative Commons Attribution license (reuse allowed)');
    expect(r.text).toContain('credit: Test video by Test channel');
    expect(r.text.split('\n').at(-1)).toMatch(/^next: analyze \{clipPath: ".*70-100\.mp4"\}$/u);
    expect(r.structured).toMatchObject({
      range: { fromSec: 70, toSec: 100 },
      durationMs: 30_000,
      licence: 'Creative Commons Attribution license (reuse allowed)',
    });
    expect(JSON.stringify(r.structured['warnings'])).toContain('LINK_CREDIT');
    expect(await sources(t)).toContain('dY7Gt90_O98 70-100.mp4');
  });

  it('without ffmpeg: one LINK_LOW_QUALITY warning', async () => {
    const t = await harness({ fetcher: { noFfmpeg: true } });
    const r = await t.call('download_video', { url: URL });
    expect(r.text.match(/LINK_LOW_QUALITY/gu)).toHaveLength(1);
    expect(r.structured['warnings']).toHaveLength(1);
  });

  it('already downloaded: the path with no job', async () => {
    const t = await harness();
    await t.call('download_video', { url: URL });
    const again = await t.call('download_video', { url: URL });
    const path = join(t.home, 'sources', 'youtube', 'dY7Gt90_O98.mp4');
    expect(again.text.split('\n')[0]).toBe(`path: ${path}`);
    expect(again.text).not.toContain('jobId');
    expect(again.text.split('\n').at(-1)).toContain('next: analyze');
    expect(again.structured).toMatchObject({ state: 'succeeded', path, warnings: [] });
    expect(again.structured['jobId']).toBeUndefined();
  });
});

describe('download_video as a job', () => {
  it('past the wait: a jobId that job_status finishes, with the path', async () => {
    const t = await harness({ waitMs: 20, fetcherOverride: slowFetcher() });
    const queued = await t.call('download_video', { url: URL });
    expect(queued.text.split('\n')[0]).toMatch(/^jobId: dl-/u);
    expect(queued.text.split('\n').at(-1)).toContain('next: call job_status');
    expect(queued.structured).toMatchObject({ videoId: 'dY7Gt90_O98', title: 'Test video' });
    expect(['queued', 'running']).toContain(queued.structured['state']);
    const done = await untilDone(t, queued.structured['jobId']);
    expect(done.structured['state']).toBe('succeeded');
    expect(done.text).toContain('saved:');
    expect(await sources(t)).toContain('dY7Gt90_O98.mp4');
  });

  it('the same call twice is the same job', async () => {
    const held = heldFetcher();
    const t = await harness({ waitMs: 20, fetcherOverride: held.fetcher });
    const a = await t.call('download_video', { url: URL });
    const b = await t.call('download_video', { url: URL });
    expect(b.structured['jobId']).toBe(a.structured['jobId']);
    held.release();
    const done = await untilDone(t, a.structured['jobId']);
    expect(done.structured['state']).toBe('succeeded');
  });

  it('counts the time spent checking the link against the wait', async () => {
    const base = createFakeVideoFetcher();
    const fetcher: VideoFetcher = {
      ...base,
      probe: async (url, opts) => {
        await new Promise((resolve) => setTimeout(resolve, 300));
        return base.probe(url, opts);
      },
      download: async (req, opts) => {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return base.download(req, opts);
      },
    };
    const t = await harness({ waitMs: 300, fetcherOverride: fetcher });
    const r = await t.call('download_video', { url: URL });
    expect(['queued', 'running']).toContain(r.structured['state']);
    await untilDone(t, r.structured['jobId']);
  });

  it('cancelling a running download through job_status leaves nothing behind', async () => {
    const t = await harness({ waitMs: 20, fetcherOverride: hangingFetcher() });
    const queued = await t.call('download_video', { url: URL });
    const id = queued.structured['jobId'];
    await untilPartFile(t);
    const cancelled = await t.call('job_status', { jobId: id, cancel: true });
    expect(cancelled.structured['state']).toBe('cancelled');
    expect(await sources(t)).toEqual([]);
    expect(await readdir(join(t.home, '.work', 'downloads')).catch(() => [])).toEqual([]);
  });

  it('a classified download failure is an error with its hint', async () => {
    const failure = engineError('LINK_GEO_BLOCKED', 'Blocked in this country.', 'Try a VPN.');
    const t = await harness({ fetcher: { downloadError: failure } });
    const r = await t.call('download_video', { url: URL });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('LINK_GEO_BLOCKED');
    expect(r.structured['state']).toBe('failed');
  });
});

/** Waits until the hanging fetcher has written its partial file, so the cancel is mid-download. */
async function untilPartFile(t: Harness): Promise<void> {
  const root = join(t.home, '.work', 'downloads');
  for (let i = 0; i < 200; i++) {
    const folders = await readdir(root).catch(() => []);
    for (const folder of folders) {
      const files = await readdir(join(root, folder)).catch(() => []);
      if (files.some((f) => f.endsWith('.part'))) return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the download never started');
}

/** A fetcher whose download waits until the test releases it by hand. */
function heldFetcher(): { fetcher: VideoFetcher; release: () => void } {
  const base = createFakeVideoFetcher();
  const gate = { open: (): void => undefined };
  const opened = new Promise<void>((resolve) => {
    gate.open = resolve;
  });
  return {
    fetcher: {
      ...base,
      download: async (req, opts) => {
        await opened;
        return base.download(req, opts);
      },
    },
    release: () => {
      gate.open();
    },
  };
}

function slowFetcher(): VideoFetcher {
  const base = createFakeVideoFetcher();
  return {
    ...base,
    download: async (req, opts) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return base.download(req, opts);
    },
  };
}

type Case = readonly [string, string, Record<string, unknown>, Setup?];

const refused = (info: Record<string, unknown>): Setup => ({ fetcher: { info } });
const probeError = (error: EngineError): Setup => ({ fetcher: { probeError: error } });

const CASES: readonly Case[] = [
  ['not a link', 'LINK_INVALID', { url: 'banana' }],
  ['not YouTube', 'LINK_UNSUPPORTED', { url: 'https://vimeo.com/123456' }],
  ['a playlist', 'LINK_NOT_A_VIDEO', { url: 'https://www.youtube.com/playlist?list=PL123' }],
  ['bad range', 'LINK_RANGE_INVALID', { url: URL, from: 50, to: 20 }],
  ['over 3 hours', 'LINK_TOO_LONG', { url: URL }, refused({ durationSec: 4 * 3600 })],
  ['live', 'LINK_LIVE', { url: URL }, refused({ liveStatus: 'is_live' })],
  ['private', 'LINK_PRIVATE', { url: URL }, refused({ availability: 'private' })],
  ['members', 'LINK_MEMBERS_ONLY', { url: URL }, refused({ availability: 'subscriber_only' })],
  ['sign in', 'LINK_SIGN_IN', { url: URL }, refused({ availability: 'needs_auth' })],
  ['no length', 'LINK_NO_DURATION', { url: URL }, refused({ durationSec: 0 })],
  [
    'range, no ffmpeg',
    'LINK_RANGE_NEEDS_FFMPEG',
    { url: URL, from: 5, to: 20 },
    { fetcher: { noFfmpeg: true } },
  ],
  ['yt-dlp missing', 'DOWNLOADER_MISSING', { url: URL }, { fetcher: { missing: true } }],
  ['disk full', 'DISK_FULL', { url: URL }, { freeBytes: 1000 }],
  [
    'probe error',
    'LINK_NETWORK',
    { url: URL },
    probeError(engineError('LINK_NETWORK', 'Offline.', 'Retry.')),
  ],
];

describe('download_video errors', () => {
  const cases = CASES.map(([name, code, args, setup]) => ({ name, code, args, setup }));
  it.each(cases)('$name is $code with a hint, and nothing is saved', async (c) => {
    const t = await harness(c.setup);
    const r = await t.call('download_video', c.args);
    expect(r.isError).toBe(true);
    expect(r.text.startsWith(`${c.code}:`)).toBe(true);
    expect(r.text).toContain('hint:');
    expect(await sources(t)).toEqual([]);
  });
});

describe('download_video in plain fake mode (no inspector override)', () => {
  it('finishes a whole video and a part, each with its path', async () => {
    h = await startHarness();
    const whole = await h.call('download_video', { url: URL });
    expect(whole.isError).toBe(false);
    expect(whole.structured).toMatchObject({ state: 'succeeded', durationMs: 343_000 });
    const part = await h.call('download_video', { url: URL, from: 10, to: 40 });
    expect(part.isError).toBe(false);
    expect(part.structured).toMatchObject({ state: 'succeeded', durationMs: 30_000 });
    expect(String(part.structured['path'])).toMatch(/10-40\.mp4$/u);
    expect(await sources(h)).toHaveLength(4);
  });
});
