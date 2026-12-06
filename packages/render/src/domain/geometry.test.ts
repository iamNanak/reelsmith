import { describe, expect, it } from 'vitest';
import { CANVAS_9X16, MIN_TEXT_PX, SAFE_BOX_9X16, isInsideBox, minTextPx } from './geometry.js';

describe('safe box (9:16)', () => {
  it('keeps text off the right 12% and the bottom 20%', () => {
    expect(SAFE_BOX_9X16).toEqual({ x: 130, y: 0, width: 820, height: 1536 });
    expect(SAFE_BOX_9X16.x + SAFE_BOX_9X16.width).toBe(950);
    expect(CANVAS_9X16).toEqual({ width: 1080, height: 1920 });
  });

  it('accepts a rect fully inside and rejects one that crosses an edge', () => {
    expect(isInsideBox({ x: 130, y: 1400, width: 820, height: 136 }, SAFE_BOX_9X16)).toBe(true);
    expect(isInsideBox({ x: 130, y: 1400, width: 821, height: 136 }, SAFE_BOX_9X16)).toBe(false);
    expect(isInsideBox({ x: 200, y: 1500, width: 100, height: 37 }, SAFE_BOX_9X16)).toBe(false);
    expect(isInsideBox({ x: 129, y: 10, width: 10, height: 10 }, SAFE_BOX_9X16)).toBe(false);
  });
});

describe('minimum text size', () => {
  it('is 4% of the frame height, rounded up: 77 px at 1920', () => {
    expect(minTextPx(1920)).toBe(77);
    expect(MIN_TEXT_PX).toBe(77);
  });
});
