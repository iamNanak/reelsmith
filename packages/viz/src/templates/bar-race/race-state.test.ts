import { describe, expect, it } from 'vitest';
import { raceState } from './race-state.js';
import type { BarRaceData } from './slots.schema.js';

const data: BarRaceData = {
  items: [{ label: 'A' }, { label: 'B' }, { label: 'C' }],
  frames: [
    { label: '2021', values: [10, 30, 20] },
    { label: '2022', values: [50, 40, 20] },
    { label: '2023', values: [60, 40, 20] },
  ],
};

describe('raceState', () => {
  it('gives the exact frame values and ranks at the first and last position', () => {
    expect(raceState(data, 0)).toEqual({
      values: [10, 30, 20],
      ranks: [2, 0, 1],
      frameLabel: '2021',
    });
    expect(raceState(data, 2)).toMatchObject({ values: [60, 40, 20], frameLabel: '2023' });
  });

  it('puts every value at the midpoint half way between two frames', () => {
    expect(raceState(data, 0.5).values).toEqual([30, 35, 20]);
  });

  it('moves an overtaking bar strictly between its two ranks', () => {
    const mid = raceState(data, 0.5).ranks[0] ?? -1;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(2);
    const early = raceState(data, 0.2).ranks[0] ?? -1;
    const late = raceState(data, 0.8).ranks[0] ?? -1;
    expect(early).toBeGreaterThan(late);
  });

  it('keeps tied bars in items order and never swaps them mid-frame', () => {
    const tied: BarRaceData = {
      items: [{ label: 'A' }, { label: 'B' }],
      frames: [
        { label: 'x', values: [5, 5] },
        { label: 'y', values: [7, 7] },
      ],
    };
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      expect(raceState(tied, p).ranks).toEqual([0, 1]);
    }
  });

  it('labels the nearest frame', () => {
    expect(raceState(data, 0.4).frameLabel).toBe('2021');
    expect(raceState(data, 0.6).frameLabel).toBe('2022');
  });
});
