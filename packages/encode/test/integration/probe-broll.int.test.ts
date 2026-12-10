import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import { createNodeFileHead } from '../../src/adapters/node-file-head.adapter.js';
import { probeBroll } from '../../src/application/probe-broll.js';
import {
  ffmpegBytes,
  ffmpegPresent,
  ffmpegSync,
  lavfi,
  makeTempDir,
  os,
  toolDeps,
} from './ffmpeg-env.js';

const ORIENTATIONS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
type Orientation = (typeof ORIENTATIONS)[number];

/** A JPEG with an Exif APP1 segment that holds only the Orientation tag (big-endian). */
function withExifOrientation(jpeg: Uint8Array, orientation: Orientation): Uint8Array {
  const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1];
  const payload = [...Buffer.from('Exif\0\0', 'latin1'), ...tiff, 0, orientation, 0, 0, 0, 0, 0, 0];
  const length = payload.length + 2;
  const segment = [0xff, 0xe1, length >> 8, length & 0xff, ...payload];
  return Uint8Array.from([...jpeg.slice(0, 2), ...segment, ...jpeg.slice(2)]);
}

/**
 * Stored 160x90: grey with a red block at the stored top-left and a green one at the stored
 * top-right. Where each lands upright is the EXIF rule both the probe and the decoder follow.
 */
const MARKED = [
  'color=c=gray:s=160x90',
  'drawbox=x=0:y=0:w=40:h=40:color=red:t=fill',
  'drawbox=x=120:y=0:w=40:h=40:color=lime:t=fill',
].join(',');

/** Upright corner (TL, TR, BL, BR) of the stored top-left and top-right blocks. */
const UPRIGHT_CORNERS: Record<Orientation, readonly [string, string]> = {
  1: ['TL', 'TR'],
  2: ['TR', 'TL'],
  3: ['BR', 'BL'],
  4: ['BL', 'BR'],
  5: ['TL', 'BL'],
  6: ['TR', 'BR'],
  7: ['BR', 'TR'],
  8: ['BL', 'TL'],
};

const uprightSize = (o: Orientation) => (o >= 5 ? [90, 160] : [160, 90]);

/** The stored pixels as the engine's decoder reads a PNG: no rotation applied. */
function cornerColours(path: string, size: number[]): Record<string, string> {
  const [w = 0, h = 0] = size;
  const rgb = ffmpegBytes([
    '-noautorotate',
    '-i',
    path,
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    '-',
  ]);
  const at = (x: number, y: number) => {
    const i = (y * w + x) * 3;
    const [r = 0, g = 0] = [rgb[i], rgb[i + 1]];
    if (r > 180 && g < 90) return 'red';
    if (g > 180 && r < 90) return 'green';
    return 'grey';
  };
  return { TL: at(10, 10), TR: at(w - 10, 10), BL: at(10, h - 10), BR: at(w - 10, h - 10) };
}

const SIPS = '/usr/bin/sips';
const sipsPresent = os === 'darwin' && existsSync(SIPS);

describe.skipIf(!ffmpegPresent)('probeBroll (real ffprobe)', () => {
  let dir = '';
  let cleanup: () => Promise<void> = () => Promise.resolve();
  beforeAll(async () => {
    ({ dir, cleanup } = await makeTempDir());
  });
  afterAll(() => cleanup());

  const run = (path: string) => {
    const tools = toolDeps();
    const { size, mtimeMs } = statSync(path);
    return probeBroll(
      {
        runner: tools.runner,
        probe: createFfprobeSourceProbe(tools),
        fileHead: createNodeFileHead(),
        os: tools.os,
      },
      { path, sizeBytes: size, mtimeMs, workDir: dir },
    );
  };

  it('a generated JPEG is an image of 640x360', async () => {
    const path = join(dir, 'frame.jpg');
    ffmpegSync([
      '-f',
      'lavfi',
      '-i',
      lavfi('testsrc', { size: '640x360' }),
      '-frames:v',
      '1',
      path,
    ]);
    expect(await run(path)).toEqual({
      ok: true,
      value: { kind: 'image', path, width: 640, height: 360 },
    });
  });

  it('a 2 s lavfi MP4 is a video of about 2 s', async () => {
    const path = join(dir, 'clip.mp4');
    const source = lavfi('testsrc', { size: '320x240', rate: 25, duration: 2 });
    ffmpegSync(['-f', 'lavfi', '-i', source, '-pix_fmt', 'yuv420p', '-c:v', 'mpeg4', path]);
    const result = await run(path);
    expect(result.ok && result.value.kind).toBe('video');
    expect(result.ok && result.value.durationMs).toBeGreaterThan(1900);
    expect(result.ok && result.value.durationMs).toBeLessThan(2200);
  });

  it('a WAV is BROLL_UNSUPPORTED', async () => {
    const path = join(dir, 'tone.wav');
    ffmpegSync(['-f', 'lavfi', '-i', 'sine=duration=1', path]);
    const result = await run(path);
    expect(!result.ok && result.error.code).toBe('BROLL_UNSUPPORTED');
  });

  it.skipIf(!sipsPresent)('a sips-made HEIC is an image with a cached PNG path', async () => {
    const jpg = join(dir, 'src.jpg');
    const heic = join(dir, 'photo one.heic');
    ffmpegSync(['-f', 'lavfi', '-i', lavfi('testsrc', { size: '640x360' }), '-frames:v', '1', jpg]);
    execFileSync(SIPS, ['-s', 'format', 'heic', jpg, '--out', heic], { stdio: 'ignore' });
    const result = await run(heic);
    expect(result.ok && result.value).toMatchObject({ kind: 'image', width: 640, height: 360 });
    const cached = result.ok ? result.value.path : '';
    expect(cached).toMatch(/broll-cache\/[0-9a-f]{16}\.png$/);
    expect(existsSync(cached)).toBe(true);
  });
  it.each(ORIENTATIONS)('a JPEG with EXIF orientation %i probes at its upright size', async (o) => {
    const stored = join(dir, `stored-${String(o)}.jpg`);
    ffmpegSync(['-f', 'lavfi', '-i', MARKED, '-frames:v', '1', '-q:v', '2', stored]);
    const path = join(dir, `orient-${String(o)}.jpg`);
    writeFileSync(path, withExifOrientation(readFileSync(stored), o));
    const [width, height] = uprightSize(o);
    expect(await run(path)).toEqual({ ok: true, value: { kind: 'image', path, width, height } });
  });

  it.skipIf(!sipsPresent).each(ORIENTATIONS)(
    'a HEIC with orientation %i caches an upright PNG at the probed size',
    async (o) => {
      const stored = join(dir, `h-stored-${String(o)}.jpg`);
      ffmpegSync(['-f', 'lavfi', '-i', MARKED, '-frames:v', '1', '-q:v', '2', stored]);
      const jpg = join(dir, `h-orient-${String(o)}.jpg`);
      writeFileSync(jpg, withExifOrientation(readFileSync(stored), o));
      const heic = join(dir, `h-orient-${String(o)}.heic`);
      execFileSync(SIPS, ['-s', 'format', 'heic', jpg, '--out', heic], { stdio: 'ignore' });
      const result = await run(heic);
      if (!result.ok) throw new Error(result.error.message);
      const size = uprightSize(o);
      expect([result.value.width, result.value.height]).toEqual(size);
      const corners = cornerColours(result.value.path, size);
      const [red, green] = UPRIGHT_CORNERS[o];
      expect([corners[red], corners[green]]).toEqual(['red', 'green']);
    },
  );
});
