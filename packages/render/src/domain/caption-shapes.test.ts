import { describe, expect, it } from 'vitest';
import { outlineBounds, shapeOutline, tapeTilt } from './caption-shapes.js';

const rect = { x: 100, y: 50, width: 200, height: 60 };
/** The skewed bar's widest sideways shift: tan 8° × half its 80 % height. */
const skew = Math.tan((8 * Math.PI) / 180) * 0.4 * 60;

describe('shapeOutline', () => {
  it('highlighter at progress 0.5 is half the width, left-anchored', () => {
    const points = shapeOutline('highlighter', rect, { progress: 0.5, seed: 0 });
    expect(points).toHaveLength(4);
    const box = outlineBounds(points);
    expect(box.x).toBeGreaterThanOrEqual(100 - 9);
    expect(box.x).toBeCloseTo(100 - skew, 6);
    expect(box.x + box.width).toBeLessThanOrEqual(200 + skew + 1e-9);
    expect(box.y).toBeCloseTo(50 + 0.15 * 60, 6);
    expect(box.y + box.height).toBeCloseTo(50 + 0.95 * 60, 6);
  });

  it('tape tilt keeps corners within slack', () => {
    const wide = { x: 0, y: 500, width: 600, height: 60 };
    const points = shapeOutline('tape', wide, { progress: 1, seed: 0, slackPx: 9 });
    expect(points).toHaveLength(4);
    expect(outlineBounds(points).height).toBeLessThanOrEqual(60 + 2 * 9);
  });

  it('tape grows by a uniform scale about its centre, never past full size', () => {
    const full = outlineBounds(shapeOutline('tape', rect, { progress: 1, seed: 0 }));
    const start = outlineBounds(shapeOutline('tape', rect, { progress: 0.01, seed: 0 }));
    expect(full).toEqual(rect);
    expect(start.width).toBeCloseTo(200 * (0.85 + 0.15 * 0.01), 6);
    expect(start.x + start.width / 2).toBeCloseTo(200, 6);
    expect(start.y + start.height / 2).toBeCloseTo(80, 6);
  });

  it('brush is deterministic', () => {
    const a = shapeOutline('brush', rect, { progress: 0.7, seed: 3 });
    expect(a).toHaveLength(24);
    expect(shapeOutline('brush', rect, { progress: 0.7, seed: 3 })).toEqual(a);
    expect(shapeOutline('brush', rect, { progress: 0.7, seed: 4 })).not.toEqual(a);
  });

  it('brush grows left to right and wobbles at most 8 % of the height', () => {
    const box = outlineBounds(shapeOutline('brush', rect, { progress: 0.5, seed: 2 }));
    expect(box.x).toBeCloseTo(100, 6);
    expect(box.x + box.width).toBeCloseTo(200, 6);
    expect(box.y).toBeGreaterThanOrEqual(50 - 0.08 * 60 - 1e-9);
    expect(box.y + box.height).toBeLessThanOrEqual(110 + 0.08 * 60 + 1e-9);
  });

  it('progress 0 → empty outline', () => {
    for (const kind of ['highlighter', 'tape', 'brush'] as const) {
      expect(shapeOutline(kind, rect, { progress: 0, seed: 1 })).toEqual([]);
    }
  });
});

describe('tapeTilt', () => {
  it('tilts at most 3° and lifts a corner by no more than the slack', () => {
    expect(tapeTilt(600, 9)).toBeCloseTo(-(Math.asin(9 / 300) * 180) / Math.PI, 9);
    expect(tapeTilt(200, 50)).toBe(-3);
    expect(tapeTilt(600, 0)).toBe(0);
    expect(Object.is(tapeTilt(600, 0), 0)).toBe(true);
  });
});

describe('outlineBounds', () => {
  it('is the smallest rect around the points', () => {
    const points = [
      { x: 3, y: 9 },
      { x: -1, y: 4 },
      { x: 7, y: 5 },
    ];
    expect(outlineBounds(points)).toEqual({ x: -1, y: 4, width: 8, height: 5 });
  });
});
