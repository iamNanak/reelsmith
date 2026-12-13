import { describe, expect, it } from 'vitest';
import { stalledOn, type StallFacts } from './draft-stall.js';

/** A 30.03 s reel on the 6 s grid; `held` lists the windows the player holds. */
function facts(playheadMs: number, held: readonly number[]): StallFacts {
  const durationMs = 30_030;
  return {
    playheadMs,
    playheadWindow: Math.min(Math.floor(playheadMs / 6000), 4),
    durationMs,
    frameMs: 1001 / 30,
    windowEndMs: (w) => {
      if (w < 0 || w > 4) return undefined;
      return w === 4 ? durationMs : (w + 1) * 6000;
    },
    has: (w) => held.includes(w),
  };
}

describe('stalledOn', () => {
  it('waits for the playhead window when it is missing', () => {
    expect(stalledOn(facts(3000, [1]))).toBe(0);
  });

  it('a stall near the end of a held window waits for the next one (QA: 5.40 s and 5.99 s)', () => {
    expect(stalledOn(facts(5400, [0]))).toBe(1);
    expect(stalledOn(facts(5990, [0]))).toBe(1);
  });

  it('a stall far from the window end, with the playhead window held, is not a draft stall', () => {
    expect(stalledOn(facts(2000, [0]))).toBeUndefined();
  });

  it('nothing is missing when the next window is held', () => {
    expect(stalledOn(facts(5990, [0, 1]))).toBeUndefined();
  });

  it('the last frame of the reel is its end, not a stall', () => {
    expect(stalledOn(facts(30_010, []))).toBeUndefined();
  });

  it('near the end of the last window there is no next window to wait for', () => {
    expect(stalledOn(facts(29_500, [4]))).toBeUndefined();
  });
});
