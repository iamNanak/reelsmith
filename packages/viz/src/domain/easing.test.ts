import { easeBackOut, easeCubicIn, easeCubicOut, easeQuadInOut } from 'd3-ease';
import { describe, expect, it } from 'vitest';
import { cubicBezier, ease } from './easing.js';

describe('ease', () => {
  it('gives the exact d3 polynomials the engine always used', () => {
    for (const t of [0, 0.1, 0.35, 0.5, 0.9, 1]) {
      expect(ease({ kind: 'cubic-out' }, t)).toBe(easeCubicOut(t));
      expect(ease({ kind: 'cubic-in' }, t)).toBe(easeCubicIn(t));
      expect(ease({ kind: 'quad-in-out' }, t)).toBe(easeQuadInOut(t));
      expect(ease({ kind: 'back-out', overshoot: 2.2 }, t)).toBe(easeBackOut.overshoot(2.2)(t));
    }
  });

  it('clamps progress to 0..1', () => {
    expect(ease({ kind: 'cubic-out' }, -0.5)).toBe(0);
    expect(ease({ kind: 'cubic-out' }, 1.5)).toBe(1);
  });

  it('overshoots past 1 only on back-out', () => {
    expect(ease({ kind: 'back-out', overshoot: 2.2 }, 0.6)).toBeGreaterThan(1);
    expect(ease({ kind: 'back-out', overshoot: 0 }, 0.6)).toBeCloseTo(easeCubicOut(0.6), 12);
  });
});

describe('cubicBezier', () => {
  it('is linear on the diagonal and exact at both ends', () => {
    expect(cubicBezier([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 5);
    expect(cubicBezier([0.4, 0, 0.2, 1], 0)).toBe(0);
    expect(cubicBezier([0.4, 0, 0.2, 1], 1)).toBe(1);
  });

  it('reads easeOutExpo as a decisive arrival', () => {
    expect(ease({ kind: 'bezier', points: [0.16, 1, 0.3, 1] }, 0.25)).toBeGreaterThan(0.75);
  });
});
