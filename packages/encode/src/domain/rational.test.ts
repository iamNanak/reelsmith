import { describe, expect, it } from 'vitest';
import { frameToMs, frameToSample, msToFrame } from './rational.js';

const ntsc = { num: 30000, den: 1001 };

describe('rational time', () => {
  it('rounds milliseconds to the nearest frame boundary', () => {
    expect(msToFrame(0, ntsc)).toBe(0);
    expect(msToFrame(1000, ntsc)).toBe(30); // 29.97 frames → 30
    expect(msToFrame(2002, ntsc)).toBe(60);
    expect(msToFrame(16, { num: 30, den: 1 })).toBe(0);
    expect(msToFrame(17, { num: 30, den: 1 })).toBe(1);
  });

  it('converts a frame back to exact milliseconds', () => {
    expect(frameToMs(60, ntsc)).toBeCloseTo(2002, 9);
  });

  it('computes the sample at an absolute frame, so rounding never accumulates', () => {
    expect(frameToSample(1, ntsc, 48_000)).toBe(1602); // 1601.6 → 1602
    expect(frameToSample(5, ntsc, 48_000)).toBe(8008); // exact
    expect(frameToSample(10_800, ntsc, 48_000)).toBe(17_297_280);
  });
});
