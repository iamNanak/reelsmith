import { describe, expect, it } from 'vitest';
import { lookTags, MIN_SHOT_MS, mineShots, sampleOf, type FrameSample } from './footage-shots.js';

const frame = (values: number[]): Uint8Array => new Uint8Array(values);

/** Samples every 250 ms over [from, to) with one look. */
function run(from: number, to: number, look: Partial<FrameSample> = {}): FrameSample[] {
  const out: FrameSample[] = [];
  for (let at = from; at < to; at += 250)
    out.push({ atMs: at, luma: 120, motion: 0.03, textLike: false, ...look });
  return out;
}

describe('sampleOf', () => {
  it('measures luma, change from the frame before and text on a dark ground', () => {
    const grey = frame(Array.from({ length: 100 }, () => 100));
    const after = frame(Array.from({ length: 100 }, () => 151));
    expect(sampleOf(grey, { atMs: 0 })).toEqual({ atMs: 0, luma: 100, motion: 0, textLike: false });
    expect(sampleOf(after, { atMs: 250, previous: grey }).motion).toBeCloseTo(0.2, 5);
    const title = frame(Array.from({ length: 100 }, (_, i) => (i < 5 ? 240 : 5)));
    expect(sampleOf(title, { atMs: 0 }).textLike).toBe(true);
    const night = frame(Array.from({ length: 100 }, () => 5));
    expect(sampleOf(night, { atMs: 0 }).textLike).toBe(false);
  });
});

describe('mineShots', () => {
  it('cuts at scene changes and keeps shots long enough for a beat', () => {
    const mined = mineShots({ cutsMs: [3000, 4000], durationMs: 7000, samples: run(0, 7000) });
    expect(mined.shots.map((s) => [s.startMs, s.endMs])).toEqual([
      [0, 3000],
      [4000, 7000],
    ]);
    expect(mined.dropped).toEqual({ short: 1, black: 0, static: 0, overlay: 0 });
    expect(mined.shots[0]).toMatchObject({ luma: 120, title: false });
  });

  it('drops black shots and trims fades at a shot’s edges', () => {
    const samples = [
      ...run(0, 3000, { luma: 5 }),
      ...run(3000, 3500, { luma: 40 }),
      ...run(3500, 7000),
      ...run(7000, 7500, { luma: 10 }),
    ];
    const mined = mineShots({ cutsMs: [3000], durationMs: 7500, samples });
    expect(mined.dropped.black).toBe(1);
    expect(mined.shots.map((s) => [s.startMs, s.endMs])).toEqual([[3500, 7000]]);
  });

  it('drops near-still shots but keeps a still title card, flagged', () => {
    const samples = [
      ...run(0, 3000, { motion: 0.001 }),
      ...run(3000, 6000, { motion: 0, luma: 20, textLike: true }),
    ];
    const mined = mineShots({ cutsMs: [3000], durationMs: 6000, samples });
    expect(mined.dropped.static).toBe(1);
    expect(mined.shots).toHaveLength(1);
    expect(mined.shots[0]).toMatchObject({ startMs: 3000, title: true });
  });

  it('ignores the motion measured across a cut', () => {
    const samples = run(0, 4000, { motion: 0.001 }).map((s) =>
      s.atMs === 0 ? { ...s, motion: 0.9 } : s,
    );
    expect(mineShots({ cutsMs: [], durationMs: 4000, samples }).dropped.static).toBe(1);
  });

  it('splits a long take into pieces of at most 6 s', () => {
    const mined = mineShots({ cutsMs: [], durationMs: 14_000, samples: run(0, 14_000) });
    expect(mined.shots.map((s) => [s.startMs, s.endMs])).toEqual([
      [0, 4667],
      [4667, 9334],
      [9334, 14_000],
    ]);
    expect(mined.shots.every((s) => s.endMs - s.startMs >= MIN_SHOT_MS)).toBe(true);
  });
});

describe('lookTags', () => {
  it('names dark, bright, busy, calm and title shots', () => {
    expect(lookTags({ luma: 30, motion: 0.1, title: false })).toEqual(['dark', 'busy']);
    expect(lookTags({ luma: 200, motion: 0.005, title: true })).toEqual([
      'bright',
      'calm',
      'title',
    ]);
    expect(lookTags({ luma: 120, motion: 0.03, title: false })).toEqual([]);
  });

  it('cuts where the picture jumps even when scdet saw no cut', () => {
    const samples = [
      ...run(0, 3000),
      ...run(3000, 6000).map((x, k) => (k === 0 ? { ...x, motion: 0.4 } : x)),
    ];
    const mined = mineShots({ cutsMs: [], durationMs: 6000, samples });
    expect(mined.shots.map((x) => x.startMs)).toEqual([0, 3000]);
  });

  it('keeps the crop the edges ask for, and drops a shot left with too little picture', () => {
    const edges = { barTop: 0.1, barBottom: 0.1, bottomText: false, corners: [] };
    const barred = mineShots({ cutsMs: [], durationMs: 3000, samples: run(0, 3000, { edges }) });
    expect(barred.shots[0]?.crop).toEqual({ top: 0.1, bottom: 0.1 });
    const boxed = { ...edges, barTop: 0.25, barBottom: 0.25 };
    const lost = mineShots({
      cutsMs: [],
      durationMs: 3000,
      samples: run(0, 3000, { edges: boxed }),
    });
    expect(lost.shots).toEqual([]);
    expect(lost.dropped.overlay).toBe(1);
  });
});
