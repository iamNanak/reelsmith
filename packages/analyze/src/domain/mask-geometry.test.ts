import { describe, expect, it } from 'vitest';
import {
  expectedMaskFrames,
  hasRoomForMask,
  maskGeometry,
  estimateMaskBytes,
} from './mask-geometry.js';

describe('maskGeometry', () => {
  it.each([
    [1080, 1920, 540, 960],
    [1920, 1080, 960, 540],
    [2160, 3840, 540, 960],
    [1280, 720, 960, 540],
    [1440, 1080, 960, 720],
    [640, 360, 640, 360],
    [960, 960, 960, 960],
  ])('scales %ix%i display size to %ix%i', (...[width, height, maskWidth, maskHeight]) => {
    expect(maskGeometry({ width, height })).toEqual({ width: maskWidth, height: maskHeight });
  });

  it('keeps both sides even and the aspect within one pixel, never cropping', () => {
    const geometry = maskGeometry({ width: 721, height: 1281 });
    expect(geometry.width % 2).toBe(0);
    expect(geometry.height % 2).toBe(0);
    expect(Math.max(geometry.width, geometry.height)).toBeLessThanOrEqual(960);
    expect(Math.abs(geometry.width - (geometry.height * 721) / 1281)).toBeLessThanOrEqual(1);
  });

  it('rounds odd small sizes to even without going below 2', () => {
    expect(maskGeometry({ width: 1, height: 3 })).toEqual({ width: 2, height: 4 });
    expect(maskGeometry({ width: 101, height: 57 })).toEqual({ width: 102, height: 58 });
  });

  it('never makes the longest side larger than 960 after rounding', () => {
    expect(maskGeometry({ width: 1919, height: 1081 }).width).toBe(960);
  });
});

describe('expectedMaskFrames', () => {
  it('counts frames on the clip grid', () => {
    expect(expectedMaskFrames({ durationMs: 30_000, frameRate: { num: 30, den: 1 } })).toBe(900);
    expect(expectedMaskFrames({ durationMs: 10_010, frameRate: { num: 30000, den: 1001 } })).toBe(
      300,
    );
  });
});

describe('estimateMaskBytes and hasRoomForMask', () => {
  it('is about 1 MB per second at 540x960 and scales with area', () => {
    expect(estimateMaskBytes({ width: 540, height: 960 }, 30_000)).toBe(30_000_000);
    expect(estimateMaskBytes({ width: 270, height: 480 }, 30_000)).toBe(7_500_000);
  });

  it('wants twice the estimate plus headroom free', () => {
    const geometry = { width: 540, height: 960 };
    expect(hasRoomForMask({ geometry, durationMs: 180_000, freeBytes: 500_000_000 })).toBe(true);
    expect(hasRoomForMask({ geometry, durationMs: 180_000, freeBytes: 400_000_000 })).toBe(false);
  });
});
