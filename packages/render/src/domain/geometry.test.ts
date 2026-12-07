import { canvasSize, CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { isInsideBox, minTextPx, safeBox } from './geometry.js';

describe('safe box', () => {
  it('keeps text off the right 12% and the bottom 20% of 9:16', () => {
    const box = safeBox(canvasSize('9:16'));
    expect(box).toEqual({ x: 130, y: 0, width: 820, height: 1536 });
    expect(box.x + box.width).toBe(950);
  });

  it.each(CanvasSchema.options)('scales with the %s frame', (canvas) => {
    const size = canvasSize(canvas);
    const box = safeBox(size);
    expect(box.x / size.width).toBeCloseTo(0.12, 2);
    expect((size.width - box.x - box.width) / size.width).toBeCloseTo(0.12, 2);
    expect(box.height / size.height).toBeCloseTo(0.8, 2);
    expect(box.y).toBe(0);
  });

  it('accepts a rect fully inside and rejects one that crosses an edge', () => {
    const box = safeBox(canvasSize('9:16'));
    expect(isInsideBox({ x: 130, y: 1400, width: 820, height: 136 }, box)).toBe(true);
    expect(isInsideBox({ x: 130, y: 1400, width: 821, height: 136 }, box)).toBe(false);
    expect(isInsideBox({ x: 200, y: 1500, width: 100, height: 37 }, box)).toBe(false);
    expect(isInsideBox({ x: 129, y: 10, width: 10, height: 10 }, box)).toBe(false);
  });
});

describe('minimum text size', () => {
  it('is 4% of the frame height, rounded up', () => {
    expect(minTextPx(canvasSize('9:16').height)).toBe(77);
    expect(minTextPx(canvasSize('16:9').height)).toBe(44);
    expect(minTextPx(canvasSize('4:5').height)).toBe(54);
  });
});
