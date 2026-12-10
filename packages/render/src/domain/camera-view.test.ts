import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { cameraView, pictureView, sourceToCrop, sourceToFrame } from './camera-view.js';
import type { Rect } from './geometry.js';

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

describe('pictureView', () => {
  /** A 16:9 clip blur-filled on 9:16: the sharp picture is 1080×912 at y 504. */
  const PICTURE = { x: 0, y: 504, width: 1080, height: 912 };

  /** Where frame point (x, y) lands on the surface through a full-surface view. */
  const land = (view: { x: number; y: number; width: number }, x: number, y: number) => {
    const k = PORTRAIT.width / view.width;
    return { x: (x - view.x) * k, y: (y - view.y) * k };
  };

  it('is undefined at scale 1', () => {
    expect(
      pictureView(PORTRAIT, PICTURE, { scale: 1, target: { x: 540, y: 960 } }),
    ).toBeUndefined();
  });

  it('zooms inside the picture and clips to it, so the picture box never grows', () => {
    const view = pictureView(PORTRAIT, PICTURE, { scale: 2, target: { x: 540, y: 960 } });
    expect(view?.clip).toEqual(PICTURE);
    // The picture's 540×456 centre fills the picture rect exactly.
    const corner = land(view as Rect, 270, 504 + 228);
    expect(corner.x).toBeCloseTo(0, 6);
    expect(corner.y).toBeCloseTo(504, 6);
    const far = land(view as Rect, 810, 504 + 684);
    expect(far.x).toBeCloseTo(1080, 6);
    expect(far.y).toBeCloseTo(1416, 6);
  });

  it('never shows the backdrop inside the picture, even aimed near its edge', () => {
    const view = pictureView(PORTRAIT, PICTURE, { scale: 1.25, target: { x: 1070, y: 520 } });
    // The inner view (864×729.6) is clamped to the picture's top-right corner.
    const topRight = land(view as Rect, 1080, 504);
    expect(topRight.x).toBeCloseTo(1080, 6);
    expect(topRight.y).toBeCloseTo(504, 6);
    const view2 = pictureView(PORTRAIT, PICTURE, { scale: 1.25, target: { x: 0, y: 1416 } });
    const bottomLeft = land(view2 as Rect, 0, 1416);
    expect(bottomLeft.x).toBeCloseTo(0, 6);
    expect(bottomLeft.y).toBeCloseTo(1416, 6);
  });

  it('is the plain camera view when the picture fills the frame', () => {
    const zoom = { scale: 1.5, target: { x: 300, y: 700 } };
    const whole = { x: 0, y: 0, ...PORTRAIT };
    expect(pictureView(PORTRAIT, whole, zoom)).toEqual(cameraView(PORTRAIT, zoom));
  });
});
