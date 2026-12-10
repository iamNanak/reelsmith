import { describe, expect, it } from 'vitest';
import {
  autoCorrection,
  colourStats,
  isNeutral,
  mixerMatrix,
  NEUTRAL_CORRECTION,
  toneAt,
  type ColourStats,
} from './auto-colour.js';

function solid(rgb: readonly [number, number, number], count = 100): Uint8Array {
  const out = new Uint8Array(count * 3);
  for (let i = 0; i < count; i += 1) out.set(rgb, i * 3);
  return out;
}

const grey: ColourStats = {
  meanLinear: [0.18, 0.18, 0.18],
  p02: 0.1,
  p50: 0.42,
  p98: 0.95,
  saturation: 0.3,
  pixels: 1000,
};

/** A room lit by a red lamp: red mean ten times green, dark, loud colour. */
const redRoom: ColourStats = {
  meanLinear: [0.22, 0.02, 0.017],
  p02: 0,
  p50: 0.14,
  p98: 0.48,
  saturation: 0.84,
  pixels: 1000,
};

describe('colourStats', () => {
  it('measures mean linear colour, luma percentiles and saturation', () => {
    const stats = colourStats(solid([128, 128, 128]));
    expect(stats.meanLinear[0]).toBeCloseTo(0.2158, 3);
    expect(stats.meanLinear[1]).toBeCloseTo(stats.meanLinear[0], 6);
    expect(stats.p50).toBeCloseTo(128 / 255, 3);
    expect(stats.saturation).toBe(0);
    expect(stats.pixels).toBe(100);
  });

  it('leaves black and clipped pixels out of the balance', () => {
    const stats = colourStats(new Uint8Array([0, 0, 0, 255, 255, 255, 200, 100, 100]));
    expect(stats.pixels).toBe(1);
    expect(stats.saturation).toBeCloseTo(0.5, 6);
  });
});

describe('autoCorrection', () => {
  it('changes nothing on a balanced, well exposed clip', () => {
    expect(isNeutral(autoCorrection(grey, 1))).toBe(true);
  });

  it('is neutral at strength 0 and when no pixel was usable', () => {
    expect(autoCorrection(redRoom, 0)).toEqual(NEUTRAL_CORRECTION);
    expect(autoCorrection({ ...redRoom, pixels: 0 }, 1)).toEqual(NEUTRAL_CORRECTION);
  });

  it('pulls a red-lit room towards neutral but keeps it red (clamped gains)', () => {
    const { gains } = autoCorrection(redRoom, 1);
    expect(gains[0]).toBeLessThan(1);
    expect(gains[1]).toBeGreaterThan(1);
    expect(gains[2]).toBeGreaterThan(1);
    // Never more than a third of a stop per channel, so the lamp's mood survives.
    for (const gain of gains) {
      expect(gain).toBeGreaterThanOrEqual(0.82 ** (1 / 2.2) - 1e-9);
      expect(gain).toBeLessThanOrEqual(1.25 ** (1 / 2.2) + 1e-9);
    }
  });

  it('lifts a dark clip at most half a stop and calms loud colour gently', () => {
    const correction = autoCorrection(redRoom, 1);
    expect(correction.exposureEv).toBeGreaterThan(0);
    expect(correction.exposureEv).toBeLessThanOrEqual(0.5);
    expect(correction.saturation).toBeLessThan(1);
    expect(correction.saturation).toBeGreaterThanOrEqual(0.88);
    expect(correction.contrast).toBeLessThanOrEqual(1.12);
  });

  it('gives the same correction for the same statistics', () => {
    expect(autoCorrection(redRoom, 0.7)).toEqual(autoCorrection(redRoom, 0.7));
  });

  it('scales with strength', () => {
    const half = autoCorrection(redRoom, 0.5);
    const full = autoCorrection(redRoom, 1);
    expect(Math.abs(1 - full.saturation)).toBeGreaterThan(Math.abs(1 - half.saturation));
  });
});

describe('toneAt and mixerMatrix', () => {
  it('keeps black and white in place and the curve rising', () => {
    const correction = autoCorrection(redRoom, 1);
    expect(toneAt(correction, 0)).toBe(0);
    expect(toneAt(correction, 1)).toBeGreaterThan(0.99);
    let last = -1;
    for (let x = 0; x <= 1; x += 0.05) {
      const y = toneAt(correction, x);
      expect(y).toBeGreaterThan(last);
      last = y;
    }
  });

  it('is the identity for the neutral correction', () => {
    expect(mixerMatrix(NEUTRAL_CORRECTION)).toEqual([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]);
    expect(toneAt(NEUTRAL_CORRECTION, 0.3)).toBeCloseTo(0.3, 6);
  });

  it('keeps a grey pixel grey under saturation alone', () => {
    const matrix = mixerMatrix({ ...NEUTRAL_CORRECTION, saturation: 0.9 });
    const out = matrix.map((row) => row.reduce((sum, value) => sum + value * 0.5, 0));
    for (const value of out) expect(value).toBeCloseTo(0.5, 6);
  });
});
