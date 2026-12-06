import { describe, expect, it } from 'vitest';
import { chooseFrameRate, frameRateToFps, FrameRateSchema } from './frame-rate.js';

const ntsc = { num: 30000, den: 1001 };

describe('chooseFrameRate', () => {
  it('keeps a standard average rate', () => {
    const result = chooseFrameRate({ avgFrameRate: ntsc, durationMs: 10_000 });
    expect(result).toEqual({ ok: true, value: ntsc });
  });

  it('snaps an odd average rate (359/12 = 29.92) to the nearest standard rate', () => {
    const result = chooseFrameRate({ avgFrameRate: { num: 359, den: 12 }, durationMs: 10_000 });
    expect(result).toEqual({ ok: true, value: ntsc });
  });

  it('ignores an implausible average (1000/1) and uses r_frame_rate', () => {
    const result = chooseFrameRate({
      avgFrameRate: { num: 1000, den: 1 },
      rFrameRate: ntsc,
      durationMs: 10_000,
    });
    expect(result).toEqual({ ok: true, value: ntsc });
  });

  it('falls back to frame count over duration', () => {
    const result = chooseFrameRate({
      avgFrameRate: { num: 0, den: 1 },
      frameCount: 600,
      durationMs: 10_000,
    });
    expect(result).toEqual({ ok: true, value: { num: 60, den: 1 } });
  });

  it('keeps a plausible non-standard rate exactly, in lowest terms', () => {
    const result = chooseFrameRate({ avgFrameRate: { num: 30, den: 2 }, durationMs: 10_000 });
    expect(result).toEqual({ ok: true, value: { num: 15, den: 1 } });
  });

  it('snaps 59.94 and 23.976', () => {
    expect(chooseFrameRate({ avgFrameRate: { num: 5994, den: 100 }, durationMs: 1 })).toEqual({
      ok: true,
      value: { num: 60000, den: 1001 },
    });
    expect(chooseFrameRate({ avgFrameRate: { num: 23976, den: 1000 }, durationMs: 1 })).toEqual({
      ok: true,
      value: { num: 24000, den: 1001 },
    });
  });

  it('fails with FRAME_RATE_UNKNOWN when nothing is plausible', () => {
    const result = chooseFrameRate({ avgFrameRate: { num: 0, den: 0 }, durationMs: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('FRAME_RATE_UNKNOWN');
    }
  });
});

describe('FrameRateSchema', () => {
  it('accepts positive integers and rejects zero denominators', () => {
    expect(FrameRateSchema.safeParse(ntsc).success).toBe(true);
    expect(FrameRateSchema.safeParse({ num: 30, den: 0 }).success).toBe(false);
  });

  it('converts to frames per second', () => {
    expect(frameRateToFps(ntsc)).toBeCloseTo(29.97, 2);
  });
});
