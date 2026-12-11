import { describe, expect, it } from 'vitest';
import { NEUTRAL_CORRECTION, type ColourCorrection } from './auto-colour.js';
import { correctionFilters, curvePoints } from './auto-colour-chain.js';

const warmer: ColourCorrection = {
  gains: [0.95, 1.04, 1.04],
  saturation: 1,
  exposureEv: 0,
  contrast: 1,
};

describe('correctionFilters', () => {
  it('adds no filter when absent or neutral', () => {
    expect(correctionFilters(undefined)).toEqual([]);
    expect(correctionFilters(NEUTRAL_CORRECTION)).toEqual([]);
  });

  it('turns gains into a colorchannelmixer and skips the curve when tone is untouched', () => {
    expect(correctionFilters(warmer)).toEqual([
      {
        name: 'colorchannelmixer',
        args: { rr: 0.95, rg: 0, rb: 0, gr: 0, gg: 1.04, gb: 0, br: 0, bg: 0, bb: 1.04 },
      },
    ]);
  });

  it('adds the tone curve for exposure or contrast', () => {
    const filters = correctionFilters({ ...warmer, exposureEv: 0.3 });
    expect(filters.map((f) => f.name)).toEqual(['colorchannelmixer', 'curves']);
  });
});

describe('curvePoints', () => {
  it('lists nine x/y points from black to white', () => {
    const points = curvePoints({ ...NEUTRAL_CORRECTION, contrast: 1.1 }).split(' ');
    expect(points).toHaveLength(9);
    expect(points[0]).toBe('0/0');
    expect(points[4]).toMatch(/^0\.5\//);
  });
});
