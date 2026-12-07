import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import { coverFit, coverFitFilters } from './cover-fit.js';

const REEL_SIZE = canvasSize('9:16');

describe('coverFit to 1080×1920', () => {
  it('scales 16:9 up to full height and crops the centre', () => {
    expect(coverFit({ width: 1920, height: 1080 }, REEL_SIZE)).toEqual({
      scaleWidth: 3414,
      scaleHeight: 1920,
      cropX: 1167,
      cropY: 0,
    });
  });

  it('fits 3:4 by height and crops the sides', () => {
    expect(coverFit({ width: 1440, height: 1920 }, REEL_SIZE)).toEqual({
      scaleWidth: 1440,
      scaleHeight: 1920,
      cropX: 180,
      cropY: 0,
    });
  });

  it('leaves 9:16 at the target size alone', () => {
    expect(coverFit({ width: 1080, height: 1920 }, REEL_SIZE)).toEqual({
      scaleWidth: 1080,
      scaleHeight: 1920,
      cropX: 0,
      cropY: 0,
    });
  });

  it('upscales an undersize 9:16 clip', () => {
    expect(coverFit({ width: 360, height: 640 }, REEL_SIZE)).toEqual({
      scaleWidth: 1080,
      scaleHeight: 1920,
      cropX: 0,
      cropY: 0,
    });
  });

  it('upscales an undersize 16:9 clip and keeps even sizes', () => {
    const fit = coverFit({ width: 640, height: 360 }, REEL_SIZE);
    expect(fit).toEqual({ scaleWidth: 3414, scaleHeight: 1920, cropX: 1167, cropY: 0 });
  });

  it('crops top and bottom of a clip taller than 9:16', () => {
    expect(coverFit({ width: 1080, height: 2400 }, REEL_SIZE)).toEqual({
      scaleWidth: 1080,
      scaleHeight: 2400,
      cropX: 0,
      cropY: 240,
    });
  });

  it('never scales below the target in either direction', () => {
    for (const size of [
      { width: 854, height: 470 },
      { width: 480, height: 640 },
      { width: 1080, height: 606 },
      { width: 1081, height: 1921 },
    ]) {
      const fit = coverFit(size, REEL_SIZE);
      expect(fit.scaleWidth).toBeGreaterThanOrEqual(1080);
      expect(fit.scaleHeight).toBeGreaterThanOrEqual(1920);
      expect(fit.scaleWidth % 2).toBe(0);
      expect(fit.scaleHeight % 2).toBe(0);
    }
  });

  it('emits scale, crop and square pixels', () => {
    const filters = coverFitFilters({ width: 1920, height: 1080 }, REEL_SIZE);
    expect(filters.map((f) => f.name)).toEqual(['scale', 'crop', 'setsar']);
    expect(filters[1]?.args).toEqual({ w: 1080, h: 1920, x: 1167, y: 0 });
  });
});

describe('coverFitFilters with a reframe path', () => {
  it('crops along the path (a per-frame expression in n) instead of the centre', () => {
    const reframe = {
      scaled: { width: 3414, height: 1920 },
      start: { x: 920, y: 0 },
      moves: [{ startFrame: 576, frames: 0, dx: 604, dy: 0 }],
    };
    const filters = coverFitFilters({ width: 1920, height: 1080 }, REEL_SIZE, reframe);
    expect(filters[0]?.args).toEqual({ w: 3414, h: 1920, flags: 'lanczos' });
    expect(filters[1]?.args).toEqual({
      w: 1080,
      h: 1920,
      x: '2*floor((920+604*gte(n,576))/2)',
      y: '0',
    });
  });
});
