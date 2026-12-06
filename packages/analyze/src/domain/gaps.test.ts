import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { findDeadAir, findVoicedGaps } from './gaps.js';

function words(ranges: [number, number][]): TranscriptWord[] {
  return ranges.map(([startMs, endMs], i) => ({
    i,
    text: `w${String(i)}`,
    range: { startMs, endMs },
    confidence: 0.9,
    filler: false,
  }));
}

describe('findDeadAir', () => {
  it('finds silences of 400 ms or more with neither words nor speech, including the ends', () => {
    const gaps = findDeadAir({
      words: words([
        [500, 700],
        [750, 1100],
        [5000, 5600],
      ]),
      speech: [
        { startMs: 480, endMs: 1150 },
        { startMs: 4990, endMs: 5600 },
      ],
      durationMs: 8000,
    });
    expect(gaps).toEqual([
      { startMs: 0, endMs: 480 },
      { startMs: 1150, endMs: 4990 },
      { startMs: 5600, endMs: 8000 },
    ]);
  });

  it('ignores pauses shorter than 400 ms', () => {
    const gaps = findDeadAir({
      words: words([
        [0, 1000],
        [1399, 2000],
      ]),
      speech: [],
      durationMs: 2000,
    });
    expect(gaps).toEqual([]);
  });

  it('treats voice activity without words as sound, not dead air', () => {
    const gaps = findDeadAir({
      words: words([
        [0, 1000],
        [3000, 4000],
      ]),
      speech: [{ startMs: 1500, endMs: 2500 }],
      durationMs: 4000,
    });
    expect(gaps).toEqual([
      { startMs: 1000, endMs: 1500 },
      { startMs: 2500, endMs: 3000 },
    ]);
  });

  it('accepts a custom minimum', () => {
    const gaps = findDeadAir({
      words: words([[0, 1000]]),
      speech: [],
      durationMs: 1300,
      minMs: 250,
    });
    expect(gaps).toEqual([{ startMs: 1000, endMs: 1300 }]);
  });

  it('reports the whole clip for silence only', () => {
    expect(findDeadAir({ words: [], speech: [], durationMs: 3000 })).toEqual([
      { startMs: 0, endMs: 3000 },
    ]);
  });
});

describe('findVoicedGaps', () => {
  it('finds voice activity between words that whisper did not transcribe (a dropped "um")', () => {
    const gaps = findVoicedGaps({
      words: words([
        [0, 1000],
        [1800, 2400],
      ]),
      speech: [{ startMs: 0, endMs: 2400 }],
    });
    expect(gaps).toEqual([{ startMs: 1000, endMs: 1800 }]);
  });

  it('keeps only the voiced part of a gap and drops short scraps', () => {
    const gaps = findVoicedGaps({
      words: words([
        [0, 1000],
        [3000, 3500],
        [3700, 4000],
      ]),
      speech: [
        { startMs: 0, endMs: 1100 },
        { startMs: 1600, endMs: 2200 },
        { startMs: 2900, endMs: 4000 },
      ],
    });
    expect(gaps).toEqual([{ startMs: 1600, endMs: 2200 }]);
  });

  it('returns nothing without words or speech', () => {
    expect(findVoicedGaps({ words: [], speech: [{ startMs: 0, endMs: 1000 }] })).toEqual([]);
    expect(findVoicedGaps({ words: words([[0, 100]]), speech: [] })).toEqual([]);
  });
});
