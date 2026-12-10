import { describe, expect, it } from 'vitest';
import { findClipCandidates, sentenceSpans } from '../../src/domain/clip-candidates.js';
import { lengthBand, lengthFit } from '../../src/domain/clip-lengths.js';
import { sentencesOf, spanTimes } from '../../src/domain/clip-sentences.js';
import { stem, topicKeywords, topicMatch } from '../../src/domain/clip-topic.js';
import { timedWords } from '../clip-words.js';

describe('sentencesOf', () => {
  it('splits on full stops, question marks and long pauses', () => {
    const words = timedWords('Why do stores fail? Most never test prices. | then they quit');
    expect(sentencesOf(words).map((s) => [s.startWord, s.endWord, s.complete])).toEqual([
      [0, 3, true],
      [4, 7, true],
      [8, 10, false],
    ]);
  });

  it('splits an unpunctuated run at a long pause', () => {
    const words = timedWords('we started small | and grew fast');
    expect(sentencesOf(words).map((s) => s.endWord)).toEqual([2, 5]);
  });
});

describe('spanTimes', () => {
  const words = timedWords('One two three. Four five six.');
  const edges = { words, speech: [], durationMs: 3000 };

  it('pads the edge words without touching the neighbours', () => {
    // "Four" starts at 1200; "three." ends at 1100.
    expect(spanTimes(edges, { startWord: 3, endWord: 5 })).toEqual({ startMs: 1100, endMs: 2550 });
  });

  it('follows VAD past the last word timing, but not beyond 0.5 s', () => {
    const speech = [{ startMs: 0, endMs: 2900 }];
    expect(spanTimes({ ...edges, speech }, { startWord: 3, endWord: 5 }).endMs).toBe(2800);
  });

  it('stays inside the clip', () => {
    expect(spanTimes(edges, { startWord: 0, endWord: 5 })).toEqual({ startMs: 0, endMs: 2550 });
  });
});

describe('lengths', () => {
  it('fits best at the ideal length and not at all outside the band', () => {
    const band = lengthBand('30-60s');
    expect(lengthFit(band, 45_000)).toBe(1);
    expect(lengthFit(band, 30_000)).toBe(0);
    expect(lengthFit(band, 61_000)).toBe(0);
    expect(lengthFit(band, 52_500)).toBeCloseTo(0.5);
  });
});

describe('topic', () => {
  it('keeps only topic words of a request, stemmed', () => {
    expect(topicKeywords('give me highlight clips about pricing and running stores')).toEqual([
      'pric',
      'run',
      'store',
    ]);
    expect(topicKeywords('the exciting moments')).toEqual([]);
    expect(stem('stories')).toBe('story');
  });

  it('measures how much of the topic a span covers', () => {
    const words = timedWords('Pricing is the hard part of a store.');
    expect(topicMatch(['pric', 'store', 'run'], words)).toEqual({
      coverage: 2 / 3,
      matched: ['pric', 'store'],
      hits: [0, 7],
    });
  });

  it('counts words in scene notes', () => {
    expect(topicMatch(['whiteboard'], [], ['a whiteboard with a chart']).coverage).toBe(1);
  });
});

/** About 4 s per sentence, so a 30-60 s clip holds 8–15 of them. */
function story(sentences: number, first = 'Why do 9 of 10 new stores fail in year one?'): string {
  const filler = 'We tested prices every week and learned what our buyers wanted.';
  return [first, ...Array.from({ length: sentences - 1 }, () => filler)].join(' ');
}

describe('findClipCandidates', () => {
  const words = timedWords(`${story(15)} | ${story(15, 'Um and then honestly it was fine.')}`);
  const durationMs = (words.at(-1)?.range.endMs ?? 0) + 500;
  const edges = { words, speech: [], durationMs };

  it('only makes spans of whole sentences inside the band', () => {
    const spans = sentenceSpans(edges, '30-60s');
    expect(spans.length).toBeGreaterThan(10);
    for (const span of spans) {
      expect(span.times.endMs - span.times.startMs).toBeGreaterThanOrEqual(30_000);
      expect(span.times.endMs - span.times.startMs).toBeLessThanOrEqual(60_000);
      expect(words[span.endWord]?.text).toMatch(/[.?!]$/u);
      expect(words[span.startWord]?.filler).toBe(false);
    }
  });

  it('ranks the clip with the strong opening first, never overlapping', () => {
    const found = findClipCandidates(edges, { length: '30-60s', maxClips: 5, keywords: [] });
    const [best] = found.clips;
    expect(best?.text.startsWith('Why do 9 of 10')).toBe(true);
    expect(best?.virality.grades.hook.grade).toMatch(/^A/u);
    const sorted = [...found.clips].sort((a, b) => a.startMs - b.startMs);
    sorted.slice(1).forEach((clip, i) => {
      expect(clip.startMs).toBeGreaterThanOrEqual(sorted[i]?.endMs ?? 0);
    });
    expect(found.clips.length).toBeLessThanOrEqual(5);
  });

  it('keeps only clips on the topic when the topic is heard', () => {
    const topical = timedWords(
      `${story(10)} | Shipping costs ate our margin. ${story(9, 'Fine.')}`,
    );
    const end = (topical.at(-1)?.range.endMs ?? 0) + 500;
    const found = findClipCandidates(
      { words: topical, speech: [], durationMs: end },
      { length: '30-60s', maxClips: 10, keywords: topicKeywords('shipping') },
    );
    expect(found.topicUnheard).toBe(false);
    expect(found.clips.every((clip) => clip.text.includes('Shipping'))).toBe(true);
  });

  it('says so and ranks by score alone when the topic is heard nowhere', () => {
    const found = findClipCandidates(edges, {
      length: '30-60s',
      maxClips: 3,
      keywords: ['crypto'],
    });
    expect(found.topicUnheard).toBe(true);
    expect(found.clips.length).toBeGreaterThan(0);
  });

  it('finds nothing when the clip is shorter than the band', () => {
    const found = findClipCandidates(edges, { length: '3-5m', maxClips: 3, keywords: [] });
    expect(found).toEqual({ clips: [], duplicates: [], considered: 0, topicUnheard: false });
  });
});

describe('clip openings', () => {
  it('never opens mid-sentence after a pause, but does after a capitalised restart', () => {
    const words = timedWords(
      'We grew fast | and it was released on an island | So here is the deal. The end is near. Then more came.',
      { wordMs: 600, gapMs: 300 },
    );
    const durationMs = (words.at(-1)?.range.endMs ?? 0) + 300;
    const starts = sentenceSpans({ words, speech: [], durationMs }, '0-30s').map(
      (s) => words[s.startWord]?.text,
    );
    expect(starts).not.toContain('and');
    expect(starts).toContain('So');
    expect(starts).toContain('We');
  });
});
