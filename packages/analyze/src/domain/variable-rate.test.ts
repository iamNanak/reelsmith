import { describe, expect, it } from 'vitest';
import { isVariableRate } from './variable-rate.js';

describe('isVariableRate', () => {
  it('is false for a constant standard rate', () => {
    const rate = { num: 30000, den: 1001 };
    expect(isVariableRate({ avgFrameRate: rate, rFrameRate: rate })).toBe(false);
    expect(
      isVariableRate({ avgFrameRate: { num: 25, den: 1 }, rFrameRate: { num: 25, den: 1 } }),
    ).toBe(false);
  });

  it('is true when the average and base rates disagree (podcast-two-speakers-01: 1000/1 vs 29.97)', () => {
    expect(
      isVariableRate({
        avgFrameRate: { num: 1000, den: 1 },
        rFrameRate: { num: 30000, den: 1001 },
      }),
    ).toBe(true);
  });

  it('is true for an averaged, non-standard fraction (talking-head-01: 359/12 from a phone)', () => {
    const rate = { num: 359, den: 12 };
    expect(isVariableRate({ avgFrameRate: rate, rFrameRate: rate })).toBe(true);
  });

  it('treats 24000/1001 and 60/1 style fractions as standard', () => {
    const film = { num: 24000, den: 1001 };
    expect(isVariableRate({ avgFrameRate: film, rFrameRate: film })).toBe(false);
    expect(
      isVariableRate({ avgFrameRate: { num: 120, den: 2 }, rFrameRate: { num: 60, den: 1 } }),
    ).toBe(false);
  });

  it('is false when nothing is known (no evidence either way)', () => {
    expect(isVariableRate({})).toBe(false);
  });

  it('is true when only a base rate is known but the frame count disagrees with it', () => {
    expect(
      isVariableRate({ rFrameRate: { num: 30, den: 1 }, frameCount: 200, durationMs: 10_000 }),
    ).toBe(true);
    expect(
      isVariableRate({ rFrameRate: { num: 30, den: 1 }, frameCount: 300, durationMs: 10_000 }),
    ).toBe(false);
  });
});
