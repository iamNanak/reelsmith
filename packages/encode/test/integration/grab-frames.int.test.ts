import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import { grabFrames, type GrabDeps } from '../../src/application/grab-frames.js';
import {
  ffmpegBytes,
  ffmpegPresent,
  ffmpegSync,
  ffprobeJson,
  makeTempDir,
  toolDeps,
} from './ffmpeg-env.js';

const GOLDEN_WEBM = fileURLToPath(
  new URL('../../../../tests/golden/clips/talking-head-01/clip.webm', import.meta.url),
);
const MAX_JPEG = 400 * 1024;

function deps(): GrabDeps {
  const tools = toolDeps();
  return { ...tools, probe: createFfprobeSourceProbe(tools) };
}

/** Writes the JPEG and reads it back: its size and its mean grey level (0–255, full range). */
async function inspect(dir: string, jpeg: Uint8Array, name: string) {
  const path = join(dir, `${name}.jpg`);
  await writeFile(path, jpeg);
  const { streams } = ffprobeJson(path) as { streams: { width: number; height: number }[] };
  const mean = ffmpegBytes([
    '-i',
    path,
    '-vf',
    'scale=1:1:flags=area',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'gray',
    'pipe:1',
  ]);
  return { width: streams[0]?.width, height: streams[0]?.height, grey: mean[0] ?? -1 };
}

describe.skipIf(!ffmpegPresent)('grabFrames (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let clip: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    clip = join(temp.dir, 'numbered.mkv');
    // 3 s at 10 fps; frame N has luma 16 + 6N, so each frame's grey level names it.
    ffmpegSync([
      ...['-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=10:d=3,format=yuv420p'],
      ...['-vf', "geq=lum='16+6*N':cb=128:cr=128", '-g', '7', '-c:v', 'ffv1', clip],
    ]);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('picks the exact frame for each time, clamps past the end and drops duplicates', async () => {
    const atMs = [1250, 0, 1250, 5000, 2900, 300];
    const result = await grabFrames(deps(), { path: clip, atMs, maxSize: 160 });
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.map((s) => s.atMs)).toEqual([1250, 0, 2900, 300]);
    const frames = [13, 0, 29, 3]; // first frame at or after each time
    for (const [i, still] of result.value.entries()) {
      expect([...still.jpeg.subarray(0, 2)]).toEqual([0xff, 0xd8]);
      const seen = await inspect(temp.dir, still.jpeg, `numbered-${String(i)}`);
      expect({ width: seen.width, height: seen.height }).toEqual({ width: 160, height: 90 });
      expect(Math.abs(seen.grey - (6 * (frames[i] ?? 0) * 255) / 219)).toBeLessThanOrEqual(3);
    }
  });

  it('shows a rotated clip upright: longest edge on the display height', async () => {
    const rotated = join(temp.dir, 'rotated.mov');
    ffmpegSync(['-display_rotation:v:0', '90', '-i', clip, '-c', 'copy', rotated]);
    const result = await grabFrames(deps(), { path: rotated, atMs: [0], maxSize: 160 });
    if (!result.ok) throw new Error(result.error.message);
    const seen = await inspect(temp.dir, result.value[0]?.jpeg ?? new Uint8Array(), 'rotated');
    expect({ width: seen.width, height: seen.height }).toEqual({ width: 90, height: 160 });
  });

  it('keeps every still under 400 KB, lowering quality (then size) when needed', async () => {
    const noisy = join(temp.dir, 'noise.mkv');
    ffmpegSync([
      ...['-f', 'lavfi', '-i', 'color=c=black:s=2048x2048:r=1:d=1,format=gray'],
      ...['-vf', "geq=lum='random(1)*255'", '-c:v', 'ffv1', noisy],
    ]);
    const result = await grabFrames(deps(), { path: noisy, atMs: [0], maxSize: 2048 });
    if (!result.ok) throw new Error(result.error.message);
    const size = result.value[0]?.jpeg.length ?? 0;
    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThanOrEqual(MAX_JPEG);
  });

  it.skipIf(!existsSync(GOLDEN_WEBM))('grabs 8 stills from a webm golden clip', async () => {
    const atMs = [500, 9000, 18_000, 27_000, 36_000, 45_000, 60_000, 999_999];
    const started = performance.now();
    const result = await grabFrames(deps(), { path: GOLDEN_WEBM, atMs, maxSize: 512 });
    const ms = performance.now() - started;
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.map((s) => s.atMs)).toEqual([...atMs.slice(0, 7), 73_102]);
    for (const still of result.value) {
      expect(still.jpeg.length).toBeGreaterThan(1000);
      expect(still.jpeg.length).toBeLessThanOrEqual(MAX_JPEG);
    }
    const seen = await inspect(temp.dir, result.value[7]?.jpeg ?? new Uint8Array(), 'golden-last');
    expect({ width: seen.width, height: seen.height }).toEqual({ width: 384, height: 512 });
    console.info(`[encode] grabFrames: 8 stills from a 73 s webm in ${ms.toFixed(0)} ms`);
  });

  it('reports CLIP_NOT_FOUND, INPUT_CORRUPT and ABORTED', async () => {
    const missing = await grabFrames(deps(), {
      path: join(temp.dir, 'nope.mov'),
      atMs: [0],
      maxSize: 64,
    });
    expect(missing.ok ? undefined : missing.error.code).toBe('CLIP_NOT_FOUND');

    const corrupt = join(temp.dir, 'corrupt.mov');
    await writeFile(
      corrupt,
      new Uint8Array(4096).map((_, i) => (i * 37) % 251),
    );
    const bad = await grabFrames(deps(), { path: corrupt, atMs: [0], maxSize: 64 });
    expect(bad.ok ? undefined : bad.error.code).toBe('INPUT_CORRUPT');

    const controller = new AbortController();
    const pending = grabFrames(deps(), {
      path: clip,
      atMs: [0, 1000, 2000],
      maxSize: 64,
      signal: controller.signal,
    });
    controller.abort();
    const cancelled = await pending;
    expect(cancelled.ok ? undefined : cancelled.error.code).toBe('ABORTED');
  });
});
