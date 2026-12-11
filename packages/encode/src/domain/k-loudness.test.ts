import { describe, expect, it } from 'vitest';
import { activeLoudness, K_RATE, kWeight, lufs, meanSquare } from './k-loudness.js';

const sine = (hz: number, amp: number, ms: number) =>
  new Float32Array((ms * K_RATE) / 1000).map(
    (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / K_RATE),
  );

const loudness = (samples: Float32Array) => {
  const k = kWeight(samples);
  // Skip the filter's first 100 ms settling.
  return lufs(meanSquare(k, K_RATE / 10, k.length));
};

describe('K-weighted loudness', () => {
  it('reads a 1 kHz sine on both stereo channels at its level in dBFS (BS.1770)', () => {
    expect(loudness(sine(1000, 0.1, 1000))).toBeCloseTo(-20, 0);
    expect(loudness(sine(1000, 0.5, 1000))).toBeCloseTo(-6, 0);
  });

  it('weights lows down and presence up, so a rumble reads quieter than its peak says', () => {
    expect(loudness(sine(30, 0.5, 1000))).toBeLessThan(-12);
    expect(loudness(sine(4000, 0.1, 1000))).toBeGreaterThan(-19);
  });

  it('measures a short sound on its active part, not its silent tail', () => {
    const tone = sine(1000, 0.1, 300);
    const tailed = new Float32Array(tone.length * 5);
    tailed.set(tone);
    expect(activeLoudness(tailed)).toBeCloseTo(activeLoudness(tone), 0);
    expect(activeLoudness(new Float32Array(K_RATE))).toBe(-Infinity);
  });
});
