import { describe, expect, it } from 'vitest';
import { clipInCut, cutFilePath, cutSpanOf } from '../../src/domain/clip-cut.js';
import type { ClipRecord } from '../../src/domain/clip-record.js';
import { timedWords } from '../clip-words.js';

const grade = { points: 80, grade: 'B+', reason: 'r' };
const clip: ClipRecord = {
  id: 'c900-960',
  startWord: 900,
  endWord: 960,
  startMs: 3_600_400,
  endMs: 3_630_000,
  score: 80,
  grades: {
    hook: grade,
    flow: grade,
    value: grade,
    energy: grade,
    visual: grade,
    trend: { points: undefined, grade: '—', reason: 'r' },
  },
  rank: 80,
  text: 'Why do prices matter so much?',
  length: 'auto',
  shots: [41, 42],
  title: 'Why prices matter',
};

describe('cutSpanOf', () => {
  it('keeps a second either side, inside the source', () => {
    expect(cutSpanOf(clip, 7_200_000)).toEqual({ startMs: 3_599_400, endMs: 3_631_000 });
    expect(cutSpanOf({ startMs: 300, endMs: 9_800 }, 10_000)).toEqual({
      startMs: 0,
      endMs: 10_000,
    });
  });
});

describe('cutFilePath', () => {
  it('names the cut after the source, in a folder per clip', () => {
    expect(
      cutFilePath({
        workDir: '/h/.work',
        analysisId: 'an-1',
        clipId: 'c900-960',
        sourcePath: '/v/My talk.mov',
      }),
    ).toBe('/h/.work/an-1/cuts/c900-960/My talk.mp4');
  });
});

describe('clipInCut', () => {
  // The cut starts at 3 600 000: "Ok." then the clip's words from 1 s in, then "Bye." after.
  const words = timedWords('Ok. | Why do prices matter so much? | Bye.', { startMs: 100 });
  const cut = { offsetMs: 3_600_000, words, speech: [], durationMs: 31_000 };

  it('shifts the clip to cut time and fits it to the cut transcript', () => {
    const fitted = clipInCut({ ...clip, endMs: 3_604_500 }, cut);
    expect(fitted.startWord).toBe(1);
    expect(fitted.endWord).toBe(6);
    expect(fitted.startMs).toBeLessThanOrEqual(words[1]?.range.startMs ?? 0);
    expect(fitted.startMs).toBeGreaterThanOrEqual(words[0]?.range.endMs ?? 0);
    expect(fitted.endMs).toBeGreaterThanOrEqual(words[6]?.range.endMs ?? 0);
    expect(fitted.endMs).toBeLessThanOrEqual(words[7]?.range.startMs ?? 0);
    expect(fitted).toMatchObject({ id: 'c900-960', title: 'Why prices matter', shots: [] });
  });

  it('finds the clip by its own words when the cut hears them later or earlier', () => {
    // Shifted 700 ms late: by time alone "Why" would fall outside and "Bye." inside.
    const late = { ...clip, startMs: 3_600_000 + 2_400, endMs: 3_600_000 + 5_400 };
    const fitted = clipInCut(late, cut);
    expect([fitted.startWord, fitted.endWord]).toEqual([1, 6]);
    expect(fitted.endMs).toBeLessThanOrEqual(words[7]?.range.startMs ?? 0);
  });

  it('falls back to time when the cut heard other words', () => {
    const other = { ...clip, text: 'Something else entirely.', endMs: 3_604_500 };
    const fitted = clipInCut(other, cut);
    expect([fitted.startWord, fitted.endWord]).toEqual([1, 6]);
  });

  it('never splits a word that straddles the shifted start', () => {
    const late = {
      ...clip,
      endMs: 3_604_500,
      startMs: 3_600_000 + (words[1]?.range.startMs ?? 0) + 100,
    };
    const fitted = clipInCut(late, cut);
    expect(fitted.startMs).toBeLessThan(words[1]?.range.startMs ?? 0);
  });
});
