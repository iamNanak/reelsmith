import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { cameraView, sourceToCrop, sourceToFrame } from './camera-view.js';

const PORTRAIT = canvasSize('9:16');

describe('sourceToCrop', () => {
  it("maps a source fraction through encode's reframe crop", () => {
    const crop = { x: 1756, y: 0, width: 3414, height: 1920 };
    // The pod01 speaker at 26.5 s: face centre x 0.703 → 2400 − 1756 = 644 px into the frame.
    const point = sourceToCrop({ x: 0.703, y: 0.5 }, crop);
    expect(point.x).toBeCloseTo(644.04, 2);
    expect(point.y).toBe(960);
  });
});

describe('sourceToFrame', () => {
  it('is a plain scale for a source of the same shape', () => {
    expect(sourceToFrame({ x: 0.25, y: 0.5 }, { width: 720, height: 1280 }, PORTRAIT)).toEqual({
      x: 270,
      y: 960,
    });
  });

  it('follows the centre crop of a landscape source on a 9:16 canvas', () => {
    // 1920×1080 → scale 1920/1080, width 3413.3; the centre 1080 px are kept.
    const point = sourceToFrame({ x: 0.5, y: 0.25 }, { width: 1920, height: 1080 }, PORTRAIT);
    expect(point.x).toBeCloseTo(540, 6);
    expect(point.y).toBeCloseTo(480, 6);
  });
});

describe('cameraView', () => {
  it('is undefined at scale 1 (the whole frame)', () => {
    expect(cameraView(PORTRAIT, { scale: 1, target: { x: 100, y: 100 } })).toBeUndefined();
  });

  it('centres the view on the target', () => {
    const view = cameraView(PORTRAIT, { scale: 2, target: { x: 540, y: 960 } });
    expect(view).toEqual({ x: 270, y: 480, width: 540, height: 960 });
  });

  it('never shows past the frame edge', () => {
    const view = cameraView(PORTRAIT, { scale: 1.25, target: { x: 1070, y: 10 } });
    expect(view).toEqual({ x: 216, y: 0, width: 864, height: 1536 });
  });
});
