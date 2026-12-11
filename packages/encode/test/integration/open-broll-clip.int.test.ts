import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import {
  openBrollClip,
  type BrollClipDeps,
  type RgbaImage,
} from '../../src/application/open-broll-clip.js';
import type { BrollClipRequest } from '../../src/domain/broll-clip-command.js';
import { filter, FilterGraphBuilder } from '../../src/domain/filter-graph.js';
import type { FrameReading } from '../../src/ports/process-runner.port.js';
import {
  ffmpegBytes,
  ffmpegPresent,
  ffmpegSync,
  lavfi,
  makeTempDir,
  toolDeps,
} from './ffmpeg-env.js';

/** Real tools; every FrameReading the runner hands out is kept so a test can await its exit. */
function spyDeps(): { deps: BrollClipDeps; readings: FrameReading[] } {
  const tools = toolDeps();
  const readings: FrameReading[] = [];
  const runner = {
    ...tools.runner,
    spawnFrames: (...args: Parameters<typeof tools.runner.spawnFrames>) => {
      const reading = tools.runner.spawnFrames(...args);
      readings.push(reading);
      return reading;
    },
  };
  return { deps: { ...tools, runner, probe: createFfprobeSourceProbe(tools) }, readings };
}

async function readAll(deps: BrollClipDeps, req: BrollClipRequest): Promise<RgbaImage[]> {
  const opened = await openBrollClip(deps, req);
  if (!opened.ok) throw new Error(opened.error.message);
  const images: RgbaImage[] = [];
  for await (const image of opened.value.frames()) images.push(image);
  await opened.value.close();
  return images;
}

const meanAbsDiff = (a: Uint8Array, b: Uint8Array): number => {
  let total = 0;
  for (let i = 0; i < a.length; i += 1) total += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return total / a.length;
};

const same = (a: RgbaImage | undefined, b: RgbaImage | undefined): boolean =>
  a !== undefined && b !== undefined && Buffer.from(a.data).equals(Buffer.from(b.data));

const BASE = { trimStartMs: 0, rate: { num: 30, den: 1 }, mode: 'cover', loop: false } as const;

describe.skipIf(!ffmpegPresent)('openBrollClip (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  const clip = (name: string) => join(temp.dir, name);

  beforeAll(async () => {
    temp = await makeTempDir();
    // Tagged BT.709 so the reader adds no colour steps and a plain grab is the same picture.
    const encode = (source: string, out: string) =>
      ffmpegSync([
        ...['-f', 'lavfi', '-i', source, '-pix_fmt', 'yuv420p', '-c:v', 'mpeg4', '-q:v', '3'],
        ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
        ...['-movflags', '+write_colr', out],
      ]);
    encode(lavfi('testsrc2', { size: '320x180', rate: 60, duration: 12 }), clip('sixty fps.mp4'));
    encode(lavfi('testsrc2', { size: '320x180', rate: 30, duration: 2 }), clip('two.mp4'));
    ffmpegSync([
      '-f',
      'lavfi',
      '-i',
      lavfi('testsrc2', { size: '160x90', rate: 10, duration: 1 }),
      clip('one.gif'),
    ]);
    // Stored 320×180, red at the top fading to blue at the bottom; shown turned 90°.
    const gradient = new FilterGraphBuilder()
      .chain({
        filters: [
          filter('color', { c: 'red', size: '320x180', duration: 1 }),
          filter('geq', { r: '255*(1-Y/H)', g: 0, b: '255*Y/H' }),
        ],
      })
      .build();
    ffmpegSync([
      '-f',
      'lavfi',
      '-i',
      gradient,
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'mpeg4',
      '-q:v',
      '2',
      clip('stored.mp4'),
    ]);
    ffmpegSync([
      '-display_rotation:v:0',
      '90',
      '-i',
      clip('stored.mp4'),
      '-c',
      'copy',
      clip('rotated.mp4'),
    ]);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('60 fps clip on a 30 fps grid, trim 1000: 300 box-size frames on the grid, no drift', async () => {
    const path = clip('sixty fps.mp4');
    const box = { width: 320, height: 180 };
    const images = await readAll(spyDeps().deps, {
      ...BASE,
      path,
      trimStartMs: 1000,
      frames: 300,
      box,
    });
    expect(images).toHaveLength(300);
    expect(images.every((image) => image.width === 320 && image.height === 180)).toBe(true);
    expect(same(images[0], images[299])).toBe(false);
    // Clip time of grid frame 299: 1000 + 299 × 1000/30 ms = 10.9667 s (clip frame 658 at 60 fps).
    const grab = ffmpegBytes([
      ...['-ss', String((1000 + (299 * 1000) / 30) / 1000), '-i', path, '-frames:v', '1'],
      ...['-vf', 'scale=w=320:h=180:flags=lanczos,format=rgba', '-f', 'rawvideo', 'pipe:1'],
    ]);
    const diffs = [296, 297, 298, 299].map((k) =>
      meanAbsDiff(images[k]?.data ?? new Uint8Array(), grab),
    );
    // Within one frame: 299 matches; frames further off on the grid do not.
    expect(Math.min(diffs[2] ?? 0, diffs[3] ?? 0)).toBeLessThan(0.5);
    expect(diffs[0]).toBeGreaterThan(2);
  });

  it('2 s clip, 120 frames wanted at 30 fps: frames 60..119 hold frame 59', async () => {
    const box = { width: 160, height: 90 };
    const images = await readAll(spyDeps().deps, {
      ...BASE,
      path: clip('two.mp4'),
      frames: 120,
      box,
    });
    expect(images).toHaveLength(120);
    expect(same(images[58], images[59])).toBe(false);
    for (let k = 60; k < 120; k += 1) expect(same(images[k], images[59])).toBe(true);
  });

  it('trim one frame before the end (render clamps to this) still gives an image', async () => {
    // render's playableTrimMs: durationMs − one frame (1000/30 ms) for a 2 s 30 fps clip.
    const trimStartMs = 2000 - 1000 / 30;
    const box = { width: 160, height: 90 };
    const req = { ...BASE, path: clip('two.mp4'), trimStartMs, frames: 3, box };
    const images = await readAll(spyDeps().deps, req);
    expect(images.length).toBeGreaterThanOrEqual(1);
  });

  it('a trim past the clip end gives no frames: BROLL_UNSUPPORTED', async () => {
    const box = { width: 160, height: 90 };
    const req = { ...BASE, path: clip('two.mp4'), trimStartMs: 5000, frames: 10, box };
    await expect(readAll(spyDeps().deps, req)).rejects.toMatchObject({
      error: { code: 'BROLL_UNSUPPORTED' },
    });
  });

  it('1 s gif, loop, 90 frames: frame 30 is frame 0 again', async () => {
    const box = { width: 160, height: 90 };
    const req = { ...BASE, path: clip('one.gif'), frames: 90, box, loop: true };
    const images = await readAll(spyDeps().deps, req);
    expect(images).toHaveLength(90);
    expect(same(images[30], images[0])).toBe(true);
    expect(same(images[15], images[0])).toBe(false);
  });

  it('rotated clip (display rotation 90): contain frames are portrait, gradient left↔right', async () => {
    const box = { width: 200, height: 200 };
    const req = { ...BASE, path: clip('rotated.mp4'), frames: 3, box, mode: 'contain' as const };
    const [image] = await readAll(spyDeps().deps, req);
    expect([image?.width, image?.height]).toEqual([113, 200]);
    const red = (x: number, y: number) => image?.data[(y * 113 + x) * 4] ?? -1;
    // Turned 90°: the stored top-to-bottom fade now runs across, so the two left corners match
    // each other and differ from the two right corners.
    expect(Math.abs(red(4, 4) - red(4, 195))).toBeLessThan(30);
    expect(Math.abs(red(108, 4) - red(108, 195))).toBeLessThan(30);
    expect(Math.abs(red(4, 4) - red(108, 4))).toBeGreaterThan(150);
  });

  it('close() before the end stops ffmpeg', async () => {
    const { deps, readings } = spyDeps();
    const box = { width: 320, height: 180 };
    const opened = await openBrollClip(deps, {
      ...BASE,
      path: clip('sixty fps.mp4'),
      frames: 300,
      box,
    });
    if (!opened.ok) throw new Error(opened.error.message);
    const iterator = opened.value.frames()[Symbol.asyncIterator]();
    expect((await iterator.next()).done).toBe(false);
    await opened.value.close();
    const exit = await readings[0]?.done();
    if (exit === undefined || exit.ok) throw new Error('ffmpeg was not stopped');
    expect(['aborted', 'signal']).toContain(exit.error.kind);
    expect(readings).toHaveLength(1);
  });
});
