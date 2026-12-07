import { describe, expect, it } from 'vitest';
import { sceneScores } from '../../test/synthetic.js';
import { detectCuts } from './cut-detect.js';
import { shotLengths, summarisePace } from './cut-pace.js';
import { median } from './stats.js';

describe('detectCuts', () => {
  it('finds hard cuts and quiet jump cuts, and nothing in steady footage', () => {
    const scores = sceneScores({ seconds: 10, fps: 30, spikes: { 60: 0.62, 150: 0.14 } });
    expect(detectCuts(scores)).toEqual([2000, 5000]);
  });

  it('finds a cut between shots of similar brightness (small score, quiet surroundings)', () => {
    const scores = sceneScores({ seconds: 6, fps: 30, noise: 0.001, spikes: { 120: 0.06 } });
    expect(detectCuts(scores)).toEqual([4000]);
  });

  it('never reports the first frame', () => {
    expect(detectCuts(sceneScores({ seconds: 2, fps: 30, spikes: { 0: 1 } }))).toEqual([]);
  });

  it('ignores a slow dissolve: moderate scores with no peak above their neighbours', () => {
    const spikes: Record<number, number> = {};
    for (let frame = 90; frame < 110; frame += 1) spikes[frame] = 0.15;
    expect(detectCuts(sceneScores({ seconds: 6, fps: 30, spikes }))).toEqual([]);
  });

  it('ignores a small bump on busy footage', () => {
    const scores = sceneScores({ seconds: 6, fps: 30, noise: 0.1, spikes: { 90: 0.12 } });
    expect(detectCuts(scores)).toEqual([]);
  });

  it('keeps the stronger of two cuts closer than the minimum gap', () => {
    const scores = sceneScores({ seconds: 4, fps: 30, spikes: { 30: 0.4, 36: 0.8 } });
    expect(detectCuts(scores)).toEqual([1200]);
  });

  it('sorts scores that arrive out of order', () => {
    const scores = sceneScores({ seconds: 4, fps: 30, spikes: { 45: 0.7 } }).reverse();
    expect(detectCuts(scores)).toEqual([1500]);
  });
});

describe('cut pace', () => {
  it('splits a reel into shots at its cuts', () => {
    expect(shotLengths({ durationMs: 10_000, cutsMs: [4000, 1000] })).toEqual([1000, 3000, 6000]);
  });

  it('ignores cuts outside the reel', () => {
    expect(shotLengths({ durationMs: 5000, cutsMs: [0, 5000, 9000] })).toEqual([5000]);
  });

  it('gives cuts per minute over all reels and the median shot', () => {
    const pace = summarisePace([
      { durationMs: 30_000, cutsMs: [10_000, 20_000] },
      { durationMs: 30_000, cutsMs: [5000, 10_000, 15_000, 20_000, 25_000] },
    ]);
    expect(pace).toEqual({ perMinute: 7, medianShotMs: 5000 });
  });

  it('is zero for no reels', () => {
    expect(summarisePace([])).toEqual({ perMinute: 0, medianShotMs: 0 });
  });

  it('median handles even and odd counts', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeUndefined();
  });
});
