import { describe, expect, it } from 'vitest';
import { clipToOwned, ownedRange, planChunks, seamBetween } from './chunks.js';

describe('planChunks', () => {
  it('is one window for a source no longer than a chunk', () => {
    expect(planChunks(600_000)).toEqual([{ index: 0, startMs: 0, endMs: 600_000 }]);
  });

  it('overlaps neighbours by 10 s and ends exactly at the source end', () => {
    const windows = planChunks(1_500_000);
    expect(windows).toEqual([
      { index: 0, startMs: 0, endMs: 600_000 },
      { index: 1, startMs: 590_000, endMs: 1_190_000 },
      { index: 2, startMs: 1_180_000, endMs: 1_500_000 },
    ]);
  });

  it('folds a short tail into the window before it', () => {
    const windows = planChunks(1_250_000);
    expect(windows.map((w) => [w.startMs, w.endMs])).toEqual([
      [0, 600_000],
      [590_000, 1_250_000],
    ]);
  });

  it('covers two hours in twelve bounded windows', () => {
    const windows = planChunks(7_200_000);
    expect(windows).toHaveLength(12);
    expect(windows.at(-1)?.endMs).toBe(7_200_000);
    expect(Math.max(...windows.map((w) => w.endMs - w.startMs))).toBeLessThanOrEqual(750_000);
  });
});

describe('ownedRange', () => {
  it('tiles the source seam to seam, with no gap and no overlap', () => {
    const windows = planChunks(1_500_000);
    const owned = windows.map((_, k) => ownedRange(windows, k));
    expect(owned[0]).toEqual({ startMs: 0, endMs: 595_000 });
    expect(owned[1]).toEqual({ startMs: 595_000, endMs: 1_185_000 });
    expect(owned[2]).toEqual({ startMs: 1_185_000, endMs: 1_500_000 });
    const [a, b] = windows;
    if (a !== undefined && b !== undefined) expect(seamBetween(a, b)).toBe(595_000);
  });

  it('cuts ranges to the owned part', () => {
    const ranges = [
      { startMs: 590_000, endMs: 600_000 },
      { startMs: 0, endMs: 10 },
    ];
    expect(clipToOwned(ranges, { startMs: 595_000, endMs: 700_000 })).toEqual([
      { startMs: 595_000, endMs: 600_000 },
    ]);
  });
});
