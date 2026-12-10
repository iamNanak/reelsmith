import { describe, expect, it } from 'vitest';
import { BROLL_STYLE_DEFAULTS } from './broll-style.js';
import { cubicBezier } from '@reelsmith/viz';
import { brollMotionAt, inHold, motionAt } from './broll-motion.js';

const fade = BROLL_STYLE_DEFAULTS.transitions.fade;
const none = BROLL_STYLE_DEFAULTS.transitions.none;
if (fade === undefined || none === undefined) throw new Error('defaults changed');

describe('cubicBezier', () => {
  it('linear is identity, ease is about 0.775 at 0.5, exact at 0 and 1', () => {
    expect(cubicBezier([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 5);
    expect(cubicBezier([0.4, 0, 0.2, 1], 0.5)).toBeCloseTo(0.775, 2);
    expect(cubicBezier([0.4, 0, 0.2, 1], 0)).toBe(0);
    expect(cubicBezier([0.4, 0, 0.2, 1], 1)).toBe(1);
    expect(cubicBezier([0.4, 0, 0.2, 1], 2)).toBe(1);
    expect(cubicBezier([0.4, 0, 0.2, 1], -1)).toBe(0);
  });

  it('stays accurate for a steep curve where Newton alone struggles', () => {
    const y = cubicBezier([1, 0, 0, 1], 0.5);
    expect(y).toBeCloseTo(0.5, 3);
  });
});

describe('motionAt', () => {
  it('lerps from to to with the easing', () => {
    expect(motionAt(fade, 0).opacity).toBe(0);
    expect(motionAt(fade, 1).opacity).toBe(1);
    expect(motionAt(fade, 0.5).opacity).toBeCloseTo(0.775, 2);
  });

  it('keeps opacity in 0..1 when the easing overshoots (scale may still overshoot)', () => {
    const pop = { ...fade, easing: [0.3, 1.4, 0.6, 1] as const, to: { ...fade.to, scale: 1 } };
    for (let i = 0; i <= 100; i += 1) {
      const { opacity } = motionAt(pop, i / 100);
      expect(opacity).toBeGreaterThanOrEqual(0);
      expect(opacity).toBeLessThanOrEqual(1);
    }
  });

  it('never lets an undershooting easing take scale under 0.01 (a picture with no size)', () => {
    const dip = {
      ...fade,
      easing: [0.3, -3, 0.7, 1] as const,
      from: { ...fade.from, scale: 0.3 },
      to: { ...fade.to, scale: 1 },
    };
    const raw = (x: number) => 0.3 + 0.7 * cubicBezier(dip.easing, x);
    const xs = Array.from({ length: 101 }, (_, i) => i / 100);
    expect(Math.min(...xs.map(raw))).toBeLessThan(0);
    for (const x of xs) expect(motionAt(dip, x).scale).toBeGreaterThanOrEqual(0.01);
    expect(motionAt(dip, 1).scale).toBe(1);
  });
});

describe('brollMotionAt', () => {
  const timing = { startMs: 1000, endMs: 3000, entryMs: 200, exitMs: 200, entry: fade };

  it('is undefined before start and at endMs', () => {
    expect(brollMotionAt(timing, 999)).toBeUndefined();
    expect(brollMotionAt(timing, 3000)).toBeUndefined();
  });

  it('starts at from, holds at to, and nears from on the last ms of the exit', () => {
    expect(brollMotionAt(timing, 1000)?.opacity).toBe(0);
    expect(brollMotionAt(timing, 2000)?.opacity).toBe(1);
    expect(brollMotionAt(timing, 2999)?.opacity).toBeLessThan(0.05);
    expect(inHold(timing, 2000)).toBe(true);
    expect(inHold(timing, 1100)).toBe(false);
    expect(inHold(timing, 2900)).toBe(false);
    expect(inHold(timing, 3000)).toBe(false);
  });

  it('takes the smaller progress when entry and exit meet', () => {
    const short = { startMs: 0, endMs: 200, entryMs: 150, exitMs: 150, entry: fade };
    const at = brollMotionAt(short, 150)?.opacity ?? -1;
    expect(at).toBeCloseTo(motionAt(fade, 50 / 150).opacity, 5);
  });

  it('a 0 ms transition is a hard cut', () => {
    const cut = { startMs: 500, endMs: 1500, entryMs: 0, exitMs: 0, entry: none };
    expect(brollMotionAt(cut, 500)).toEqual(none.to);
    expect(brollMotionAt(cut, 1499)).toEqual(none.to);
    expect(brollMotionAt(cut, 1500)).toBeUndefined();
    expect(inHold(cut, 500)).toBe(true);
  });
});
