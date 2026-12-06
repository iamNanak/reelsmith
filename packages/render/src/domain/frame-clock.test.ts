import { describe, expect, it } from 'vitest';
import {
  firstFrameAtOrAfter,
  frameCountFor,
  frameDurationMs,
  frameIndexAtMs,
  frameStartMs,
} from './frame-clock.js';

const NTSC = { num: 30000, den: 1001 };
const P30 = { num: 30, den: 1 };
const P60 = { num: 60, den: 1 };

describe('frameCountFor', () => {
  it('counts every frame that starts before the end', () => {
    expect(frameCountFor(P30, 30_000)).toBe(900);
    expect(frameCountFor(P60, 30_000)).toBe(1800);
    expect(frameCountFor(P30, 30_001)).toBe(901);
  });

  it('uses the exact fraction for 29.97 fps', () => {
    // 9000 ms * 30000 / 1001 / 1000 = 269.73… → 270 frames start before 9 s.
    expect(frameCountFor(NTSC, 9000)).toBe(270);
  });

  it('returns 0 for an empty timeline', () => {
    expect(frameCountFor(P30, 0)).toBe(0);
  });
});

describe('frameStartMs', () => {
  it('is index × den × 1000 / num', () => {
    expect(frameStartMs(P30, 0)).toBe(0);
    expect(frameStartMs(P30, 3)).toBe(100);
    expect(frameStartMs(NTSC, 30)).toBeCloseTo(1001, 9);
  });

  it('does not drift over long clips', () => {
    expect(frameStartMs(NTSC, 30_000)).toBeCloseTo(1_001_000, 6);
  });
});

describe('frameIndexAtMs', () => {
  it('finds the frame on screen at a time', () => {
    expect(frameIndexAtMs(P30, 0)).toBe(0);
    expect(frameIndexAtMs(P30, 99.9)).toBe(2);
    expect(frameIndexAtMs(P30, 100)).toBe(3);
  });

  it('is exact on 29.97 boundaries', () => {
    expect(frameIndexAtMs(NTSC, 1001)).toBe(30);
    expect(frameIndexAtMs(NTSC, 1000.99)).toBe(29);
  });

  it('round-trips every frame start', () => {
    for (let i = 0; i < 2000; i++) {
      expect(frameIndexAtMs(NTSC, frameStartMs(NTSC, i))).toBe(i);
    }
  });
});

describe('firstFrameAtOrAfter', () => {
  it('is never early and at most one frame late', () => {
    for (const ms of [0, 1, 33, 34, 400, 2350, 2750.5]) {
      const index = firstFrameAtOrAfter(NTSC, ms);
      const start = frameStartMs(NTSC, index);
      expect(start).toBeGreaterThanOrEqual(ms - 1e-9);
      expect(start - ms).toBeLessThan(frameDurationMs(NTSC));
    }
  });
});

describe('frameDurationMs', () => {
  it('is 1000 × den / num', () => {
    expect(frameDurationMs(P60)).toBeCloseTo(16.667, 3);
    expect(frameDurationMs(NTSC)).toBeCloseTo(33.367, 3);
  });
});
