import { stillColour, type StreamColour } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import {
  checkGrabRequest,
  clampTimes,
  grabArgs,
  JPEG_QSCALES,
  jpegAttempts,
  lastFrameArgs,
  lastFrameMs,
  stillFilters,
  stillSize,
} from './grab-frames.js';
import type { VideoFacts } from './probe-facts.js';

const noRate: VideoFacts = {
  codec: 'vp9',
  width: 1920,
  height: 1080,
  displayWidth: 1080,
  displayHeight: 1920,
  rotation: 90,
  pixFmt: 'yuv420p',
  bitDepth: 8,
};
const video: VideoFacts = { ...noRate, avgFrameRate: { num: 30, den: 1 } };

describe('checkGrabRequest', () => {
  it('keeps the first of each duplicate time, in request order', () => {
    const checked = checkGrabRequest({ atMs: [500, 100, 500, 0, 100], maxSize: 512 });
    expect(checked).toEqual({ ok: true, value: [500, 100, 0] });
  });

  it('counts the limit after removing duplicates', () => {
    const times = [1, 2, 3, 4, 5, 6, 7, 8, 8, 8];
    expect(checkGrabRequest({ atMs: times, maxSize: 512 }).ok).toBe(true);
    const nine = checkGrabRequest({ atMs: [...times, 9], maxSize: 512 });
    expect(nine.ok ? undefined : nine.error.code).toBe('GRAB_TOO_MANY');
  });

  it.each([[-1], [Number.NaN], [Number.POSITIVE_INFINITY]])('rejects time %s', (bad) => {
    const checked = checkGrabRequest({ atMs: [0, bad], maxSize: 512 });
    expect(checked.ok ? undefined : checked.error.code).toBe('GRAB_TIME_INVALID');
  });

  it.each([[0], [15], [512.5], [5000]])('rejects maxSize %s', (bad) => {
    const checked = checkGrabRequest({ atMs: [0], maxSize: bad });
    expect(checked.ok ? undefined : checked.error.code).toBe('GRAB_SIZE_INVALID');
  });
});

describe('lastFrameMs and clampTimes', () => {
  it('is one frame before the end, on the average frame rate', () => {
    expect(lastFrameMs({ ...video, durationMs: 3000 }, 3000)).toBe(2966);
    expect(lastFrameMs({ ...video, avgFrameRate: { num: 359, den: 12 } }, 73_136)).toBe(73_102);
  });

  it('falls back to the format duration and 30 fps, never below 0', () => {
    expect(lastFrameMs(noRate, 1000)).toBe(966);
    expect(lastFrameMs(video, 10)).toBe(0);
  });

  it('clamps past-the-end times to the last frame and drops the new duplicates', () => {
    expect(clampTimes([100, 5000, 2966, 9000, 50], 2966)).toEqual([100, 2966, 50]);
  });
});

describe('stillSize', () => {
  it('makes the longest edge maxSize and keeps the display aspect', () => {
    expect(stillSize({ width: 1080, height: 1920 }, 512)).toEqual({ width: 288, height: 512 });
    expect(stillSize({ width: 1920, height: 1080 }, 768)).toEqual({ width: 768, height: 432 });
  });

  it('never upscales a source smaller than maxSize', () => {
    expect(stillSize({ width: 480, height: 640 }, 768)).toEqual({ width: 480, height: 640 });
  });
});

describe('stillFilters', () => {
  const size = { width: 288, height: 512 };
  const scaleOf = (tags: StreamColour) => {
    const filters = stillFilters({ path: '/a.mov', size, qscale: 3, colour: stillColour(tags) });
    return filters.find((f) => f.name === 'scale')?.args;
  };
  const reads = (in_color_matrix: string, in_range: string) => ({
    w: 288,
    h: 512,
    flags: 'lanczos+accurate_rnd+full_chroma_int',
    in_color_matrix,
    in_range,
    out_range: 'full',
    out_color_matrix: 'bt601',
  });

  it('reads our reels (tagged BT.709, limited range) as tagged', () => {
    expect(scaleOf({ colorSpace: 'bt709', colorRange: 'tv', height: 1920 })).toEqual(
      reads('bt709', 'tv'),
    );
  });

  it('reads untagged SD as BT.601 and untagged HD as BT.709, both limited range', () => {
    expect(scaleOf({ height: 360 })).toEqual(reads('smpte170m', 'tv'));
    expect(scaleOf({ height: 1080 })).toEqual(reads('bt709', 'tv'));
  });

  it('reads a tagged BT.601 stream and a full-range stream as tagged', () => {
    expect(scaleOf({ colorSpace: 'smpte170m', colorRange: 'tv', height: 480 })).toEqual(
      reads('smpte170m', 'tv'),
    );
    expect(scaleOf({ colorSpace: 'bt709', colorRange: 'pc', height: 1080 })).toEqual(
      reads('bt709', 'pc'),
    );
  });

  it('takes HDR through the reel’s colour approximation before the scale', () => {
    const colour = stillColour({
      colorSpace: 'bt2020nc',
      colorTransfer: 'arib-std-b67',
      height: 2160,
    });
    const filters = stillFilters({ path: '/a.mov', size, qscale: 3, colour }, ['reverse']);
    expect(filters.map((f) => f.name)).toEqual([
      'format',
      'colorspace',
      'scale',
      'reverse',
      'format',
    ]);
    expect(filters[1]?.args).toEqual({
      all: 'bt709',
      iall: 'bt2020',
      format: 'yuv420p',
      dither: 'fsb',
    });
    expect(filters[2]?.args).toEqual(reads('bt709', 'tv'));
  });
});

describe('ffmpeg arguments', () => {
  const size = { width: 288, height: 512 };
  const colour = stillColour({ colorSpace: 'bt709', colorRange: 'tv', height: 1920 });

  it('seeks on the input and writes one full-range JPEG to stdout', () => {
    const args = grabArgs({ path: '/clips/a b.mov', atMs: 1234, size, qscale: 3, colour });
    expect(args).toMatchSnapshot();
  });

  it('takes the last frame by reading the final frames backwards', () => {
    const args = lastFrameArgs({ path: '/clips/a.mov', windowMs: 100, size, qscale: 5, colour });
    expect(args).toMatchSnapshot();
    expect(args.slice(args.indexOf('-sseof'), args.indexOf('-sseof') + 2)).toEqual([
      '-sseof',
      '-0.100',
    ]);
  });

  it('lowers quality step by step (qscale rises) for the size retry', () => {
    expect([...JPEG_QSCALES]).toEqual([...JPEG_QSCALES].sort((a, b) => a - b));
    expect(JPEG_QSCALES.at(-1)).toBe(31);
  });

  it('tries every quality at full size first, then shrinks at the lowest quality', () => {
    const attempts = jpegAttempts({ width: 64, height: 36 });
    expect(attempts.slice(0, JPEG_QSCALES.length).map((a) => a.qscale)).toEqual([...JPEG_QSCALES]);
    expect(attempts.slice(JPEG_QSCALES.length)).toEqual([
      { size: { width: 48, height: 27 }, qscale: 31 },
      { size: { width: 36, height: 20 }, qscale: 31 },
      { size: { width: 27, height: 15 }, qscale: 31 },
      { size: { width: 20, height: 11 }, qscale: 31 },
    ]);
  });
});
