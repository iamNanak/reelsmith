import type { FrameRate, TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { segmentBoundaries } from './caption-segments.js';
import { buildSubtitleCues } from './subtitle-cues.js';
import { buildTranslationCues } from './subtitle-translation-cues.js';

const FPS24: FrameRate = { num: 24, den: 1 };

function word(i: number, text: string, ...[startMs, endMs]: [number, number]): TimelineWord {
  const range = { startMs, endMs };
  return { i, text, emphasis: false, source: range, output: range };
}

/** Words of 300 ms spaced 350 ms apart: one sentence, no pauses. */
const words = Array.from({ length: 8 }, (_, k) => word(k, `w${String(k)}`, k * 350, k * 350 + 300));
const segments = [
  { startWord: 0, endWord: 2, text: 'uno' },
  { startWord: 3, endWord: 7, text: 'dos' },
];

describe('buildSubtitleCues with segment boundaries', () => {
  it('without boundaries keeps today’s cues (one cue for the sentence)', () => {
    const plain = buildSubtitleCues(words, FPS24, { durationMs: 60_000 });
    expect(plain.map((c) => c.lines)).toEqual([['w0 w1 w2 w3 w4 w5 w6 w7']]);
    expect(buildSubtitleCues(words, FPS24, { durationMs: 60_000, boundaries: [] })).toEqual(plain);
  });

  it('never lets a spoken cue span two segments', () => {
    const boundaries = segmentBoundaries(segments);
    const cues = buildSubtitleCues(words, FPS24, { durationMs: 60_000, boundaries });
    expect(cues.map((c) => c.lines)).toEqual([['w0 w1 w2'], ['w3 w4 w5 w6 w7']]);
  });

  it('breaks at the end of a segment before a gap too', () => {
    const boundaries = segmentBoundaries([{ startWord: 0, endWord: 4, text: 'cinco' }]);
    const cues = buildSubtitleCues(words, FPS24, { durationMs: 60_000, boundaries });
    expect(cues.map((c) => c.lines)).toEqual([['w0 w1 w2 w3 w4'], ['w5 w6 w7']]);
  });

  it('lines up with the translation cues: same starts', () => {
    const boundaries = segmentBoundaries(segments);
    const spoken = buildSubtitleCues(words, FPS24, { durationMs: 60_000, boundaries });
    const translated = buildTranslationCues({ words, segments, rate: FPS24, durationMs: 60_000 });
    expect(translated.cues.map((c) => c.startMs)).toEqual(spoken.map((c) => c.startMs));
  });

  it('breaks before the word after a replace span that a boundary splits, like the pages', () => {
    // Word 6 is joined to word 5 (one folded span); segments 0–5 and 6–9 split the span.
    const joined = Array.from({ length: 10 }, (_, k) =>
      k === 6
        ? { ...word(k, '', k * 350, k * 350 + 300), joinedTo: 5 }
        : word(k, `w${String(k)}`, k * 350, k * 350 + 300),
    );
    const split = [
      { startWord: 0, endWord: 5, text: 'uno' },
      { startWord: 6, endWord: 9, text: 'dos' },
    ];
    const boundaries = segmentBoundaries(split);
    const spoken = buildSubtitleCues(joined, FPS24, { durationMs: 60_000, boundaries });
    expect(spoken.map((c) => c.lines)).toEqual([['w0 w1 w2 w3 w4 w5'], ['w7 w8 w9']]);
    const translated = buildTranslationCues({
      words: joined,
      segments: split,
      rate: FPS24,
      durationMs: 60_000,
    });
    expect(translated.cues.map((c) => c.startMs)).toEqual(spoken.map((c) => c.startMs));
  });
});
