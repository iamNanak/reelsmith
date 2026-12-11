import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { fitBrollSpan, fitBrollSpans, type BrollRoom } from './broll-fit.js';

/** 60 words, 500 ms apart and 400 ms long. */
const WORDS: TranscriptWord[] = Array.from({ length: 60 }, (_, i) => ({
  i,
  text: `w${String(i)}`,
  range: { startMs: i * 500, endMs: i * 500 + 400 },
  confidence: 0.98,
  filler: false,
}));

const room = (over: Partial<BrollRoom> = {}): BrollRoom => ({
  words: WORDS,
  cues: [],
  taken: [],
  ...over,
});

describe('fitBrollSpan', () => {
  it('keeps a picture that is already clear where it was asked', () => {
    const span = { startWord: 10, endWord: 14 };
    expect(fitBrollSpan(room({ cues: [{ startWord: 30, endWord: 31 }] }), span)).toBe(span);
  });

  it('slides a picture off a featured cue and its entrance, earlier first', () => {
    // Cue on words 20–21 (10 000–10 900 ms); the picture must end by 9400 ms.
    const fitted = fitBrollSpan(room({ cues: [{ startWord: 20, endWord: 21 }] }), {
      startWord: 17,
      endWord: 21,
    });
    expect(fitted).toEqual({ startWord: 14, endWord: 18 });
  });

  it('slides later when earlier would hit the hook or another picture', () => {
    const fitted = fitBrollSpan(
      room({ cues: [{ startWord: 8, endWord: 8 }], taken: [{ startWord: 0, endWord: 4 }] }),
      { startWord: 6, endWord: 9 },
    );
    expect(fitted).toEqual({ startWord: 10, endWord: 13 });
  });

  it('leaves the words as asked when nothing nearby fits', () => {
    const cues = Array.from({ length: 30 }, (_, k) => ({ startWord: k * 2, endWord: k * 2 }));
    const span = { startWord: 20, endWord: 23 };
    expect(fitBrollSpan(room({ cues }), span)).toBe(span);
  });
});

describe('fitBrollSpans', () => {
  it('spaces back-to-back pictures at least 2 s apart, keeping their other fields', () => {
    const picks = [
      { id: 'a', startWord: 10, endWord: 13 },
      { id: 'b', startWord: 14, endWord: 17 },
    ];
    const fitted = fitBrollSpans(room(), picks);
    expect(fitted[0]).toEqual(picks[0]);
    expect(fitted[1]).toMatchObject({ id: 'b' });
    const gapMs = (fitted[1]?.startWord ?? 0) * 500 - (13 * 500 + 400);
    expect(gapMs).toBeGreaterThanOrEqual(2000);
  });

  it('does not count a visual already on the same words as taken', () => {
    const pick = { id: 'a', startWord: 10, endWord: 13 };
    expect(fitBrollSpans(room({ taken: [{ startWord: 10, endWord: 13 }] }), [pick])).toEqual([
      pick,
    ]);
  });
});
