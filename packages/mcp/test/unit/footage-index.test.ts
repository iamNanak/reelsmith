import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Command, ProcessRunner } from '@reelsmith/platform';
import { ok } from '@reelsmith/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFootageIndex } from '../../src/adapters/broll/footage-index.adapter.js';
import { folderVideos } from '../../src/adapters/broll/folder-broll.adapter.js';
import type { FootageTools } from '../../src/adapters/broll/footage-scan.js';

const FRAME = 96 * 54;

/** 12 s of footage: cuts at 4 s and 8 s, the last shot black. */
function greyFrames(): Uint8Array {
  const frames = 48;
  const out = new Uint8Array(frames * FRAME);
  for (let k = 0; k < frames; k += 1)
    out.fill(k >= 32 ? 4 : 100 + (k % 2) * 30, k * FRAME, (k + 1) * FRAME);
  return out;
}

const PROBE = JSON.stringify({
  format: { duration: '12.000' },
  streams: [{ width: 1920, height: 1080 }],
});

function fakeRunner(calls: Command[], probe = PROBE): ProcessRunner {
  const done = (stdout: Uint8Array | string) =>
    ok({
      exitCode: 0,
      stdout: typeof stdout === 'string' ? new TextEncoder().encode(stdout) : stdout,
      stderrTail: '',
    });
  return {
    run: async (cmd) => {
      calls.push(cmd);
      if (cmd.file === 'ffprobe') return done(probe);
      if (cmd.args.some((a) => a.includes('scdet')))
        return done('lavfi.scd.time=4.000\nlavfi.scd.time=8.000\n');
      if (cmd.args.includes('rawvideo')) return done(greyFrames());
      await writeFile(cmd.args.at(-1) ?? '', 'jpeg');
      return done('');
    },
    spawn: () => {
      throw new Error('not used');
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  };
}

let root: string;
let cacheDir: string;
let calls: Command[];
beforeEach(async () => {
  const base = await mkdtemp(join(tmpdir(), 'footage-'));
  root = join(base, 'broll');
  cacheDir = join(base, 'cache');
  await mkdir(join(root, 'news'), { recursive: true });
  await writeFile(join(root, 'news', 'crowd-cinema.mp4'), 'not really a video');
  await writeFile(join(root, 'still.jpg'), 'a picture');
  calls = [];
});
afterEach(async () => {
  await rm(join(root, '..'), { recursive: true, force: true });
});

const tools = (probe = PROBE): Promise<FootageTools> =>
  Promise.resolve({ runner: fakeRunner(calls, probe), ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });

const indexWith = (found: () => Promise<FootageTools | undefined> = () => tools()) =>
  createFootageIndex({ root, cacheDir, videos: () => folderVideos(root), tools: found });

describe('footage index', () => {
  it('cuts each video into shots with a thumbnail and tags, leaving black out', async () => {
    const report = await indexWith().report({ waitMs: 5000 });
    expect(report.pending).toEqual([]);
    const [file] = report.files;
    expect(file).toMatchObject({
      file: 'news/crowd-cinema.mp4',
      durationMs: 12_000,
      width: 1920,
      height: 1080,
      dropped: { short: 0, black: 1, static: 0, overlay: 0 },
    });
    expect(file?.shots[0]).toMatchObject({ onWhite: true, scale: 0.75, soft: false });
    expect(file?.shots.map((s) => [s.id, s.startMs, s.endMs])).toEqual([
      ['shot:news/crowd-cinema.mp4#0', 0, 4000],
      ['shot:news/crowd-cinema.mp4#4000', 4000, 8000],
    ]);
    expect(file?.shots[0]?.tags).toEqual(['new', 'crowd', 'cinema', 'busy']);
    expect(await readFile(file?.shots[0]?.thumbnail ?? '', 'utf8')).toBe('jpeg');
  });

  it('reads the cache back until the file changes', async () => {
    await indexWith().report({ waitMs: 5000 });
    const first = calls.length;
    const again = await indexWith().report({ waitMs: 5000 });
    expect(again.files[0]?.shots).toHaveLength(2);
    expect(calls).toHaveLength(first);
    await utimes(join(root, 'news', 'crowd-cinema.mp4'), new Date(), new Date(2030, 0, 1));
    await indexWith().report({ waitMs: 5000 });
    expect(calls.length).toBeGreaterThan(first);
  });

  it('lists a video still indexing as pending, then finds it on the next report', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const index = indexWith(async () => {
      await gate;
      return tools();
    });
    const early = await index.report({ waitMs: 10 });
    expect(early.pending).toEqual(['news/crowd-cinema.mp4']);
    expect(early.files).toEqual([]);
    release();
    const later = await index.report({ waitMs: 5000 });
    expect(later.files).toHaveLength(1);
  });

  it('takes the original link from the notes file, keeping its words out of the tags', async () => {
    await writeFile(join(root, 'news', 'crowd-cinema.mp4.txt'), 'march https://example.org/clip');
    const [file] = (await indexWith().report({ waitMs: 5000 })).files;
    expect(file?.shots[0]?.sourceUrl).toBe('https://example.org/clip');
    expect(file?.shots[0]?.tags).toEqual(['new', 'crowd', 'cinema', 'march', 'busy']);
  });

  it('marks shots blown up past the limit as soft, and reads a turned phone clip as tall', async () => {
    const phone = JSON.stringify({
      format: { duration: '12.000' },
      streams: [{ width: 640, height: 360, side_data_list: [{ rotation: -90 }] }],
    });
    const report = await indexWith(() => tools(phone)).report({ waitMs: 5000 });
    expect(report.files[0]).toMatchObject({ width: 360, height: 640 });
    expect(report.files[0]?.shots[0]).toMatchObject({ onWhite: false, scale: 3, soft: true });
    expect(report.maxUpscale).toBe(1.3);
  });

  it('reports a problem when ffmpeg is missing', async () => {
    const report = await indexWith(() => Promise.resolve(undefined)).report({ waitMs: 5000 });
    expect(report.problems).toEqual([
      { file: 'news/crowd-cinema.mp4', message: 'ffmpeg and ffprobe were not found' },
    ]);
  });
});
