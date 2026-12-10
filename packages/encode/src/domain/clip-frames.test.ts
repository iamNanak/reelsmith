import { stillColour } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import {
  bestMotionStartMs,
  clipFrameFilters,
  clipFrameIndex,
  clipFramesArgs,
  frameChanges,
  motionSampleArgs,
} from './clip-frames.js';

const sdr = stillColour({ colorSpace: 'bt709', colorRange: 'tv', height: 1080 });
const spec = {
  path: '/clips/street.mp4',
  startMs: 1500,
  size: { width: 1080, height: 958 },
  rate: { num: 30000, den: 1001 },
  colour: sdr,
};

describe('clipFrameFilters', () => {
  it('puts the clip on the reel grid, then crops it to fill the box', () => {
    const names = clipFrameFilters(spec).map((f) => f.name);
    expect(names).toEqual(['fps', 'scale', 'crop', 'format']);
    const [fps, scale, crop, format] = clipFrameFilters(spec);
    expect(fps?.args).toEqual({ fps: '30000/1001' });
    expect(scale?.args).toMatchObject({
      w: 1080,
      h: 958,
      force_original_aspect_ratio: 'increase',
      in_color_matrix: 'bt709',
      in_range: 'tv',
    });
    expect(crop?.args).toEqual({ w: 1080, h: 958 });
    expect(format?.args).toEqual(['rgba']);
  });

  it('brings HDR down to SDR first, as the reel does', () => {
    const hdr = stillColour({
      colorSpace: 'bt2020nc',
      colorTransfer: 'arib-std-b67',
      height: 2160,
    });
    const filters = clipFrameFilters({ ...spec, colour: hdr });
    expect(filters.length).toBeGreaterThan(4);
    expect(filters.at(-4)?.name).toBe('fps');
  });
});

describe('clipFramesArgs', () => {
  it('seeks before the input and reads only the video as raw RGBA', () => {
    const args = clipFramesArgs(spec);
    expect(args.slice(args.indexOf('-ss'), args.indexOf('-ss') + 4)).toEqual([
      '-ss',
      '1.500',
      '-i',
      '/clips/street.mp4',
    ]);
    expect(args).toEqual(expect.arrayContaining(['-map', '0:v:0', '-an', '-sn', '-dn']));
    expect(args.slice(-5)).toEqual(['-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
    expect(args.join(' ')).not.toContain('libx264');
  });
});

describe('clipFrameIndex', () => {
  it('counts reel frames from where the reader started', () => {
    const rate = { num: 30, den: 1 };
    expect(clipFrameIndex(1000, 1000, rate)).toBe(0);
    expect(clipFrameIndex(1000, 1033, rate)).toBe(1);
    expect(clipFrameIndex(1000, 2000, rate)).toBe(30);
    expect(clipFrameIndex(1000, 900, rate)).toBe(-3);
  });
});

describe('motion', () => {
  it('samples tiny grey frames from the start, for a limited time', () => {
    const args = motionSampleArgs({
      path: '/c.mov',
      fps: 4,
      size: { width: 32, height: 18 },
      maxMs: 120_000,
    });
    expect(args).toEqual(expect.arrayContaining(['-t', '120.000', '-i', '/c.mov']));
    expect(args).toContain('fps=fps=4,scale=w=32:h=18,format=gray');
  });

  it('measures the change between neighbouring frames', () => {
    const bytes = Uint8Array.from([0, 0, 10, 20, 10, 20, 255]);
    expect(frameChanges(bytes, 2)).toEqual([0, 15, 0]);
  });

  it('starts at the liveliest stretch of the clip', () => {
    // 4 samples a second: still for 2 s, busy from 2.5 s to 4 s, still again.
    const changes = [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 9, 9, 9, 9, 9, 9, 1, 1, 1, 1];
    expect(bestMotionStartMs(changes, { fps: 4, spanMs: 1500 })).toBe(2250);
  });

  it('starts at 0 when the clip is no longer than the span, or all still', () => {
    expect(bestMotionStartMs([0, 5, 5], { fps: 4, spanMs: 2000 })).toBe(0);
    expect(bestMotionStartMs(new Array<number>(40).fill(0), { fps: 4, spanMs: 2000 })).toBe(0);
  });
});
