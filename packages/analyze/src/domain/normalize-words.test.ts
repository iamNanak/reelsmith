import { TranscriptSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { normalizeWords } from './normalize-words.js';
import type { RawWord } from './tokens-to-words.js';

function raw(text: string, [startMs, endMs]: [number, number], confidence = 0.9): RawWord {
  return { text, startMs, endMs, confidence };
}

function assertValid(words: ReturnType<typeof normalizeWords>) {
  const parsed = TranscriptSchema.safeParse({ language: 'en', model: 'test', words });
  expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
}

describe('normalizeWords', () => {
  it('numbers words and marks none as fillers yet', () => {
    const words = normalizeWords([raw('So', [500, 700]), raw('today', [750, 1100])], {
      durationMs: 5000,
    });
    expect(words).toEqual([
      { i: 0, text: 'So', range: { startMs: 500, endMs: 700 }, confidence: 0.9, filler: false },
      { i: 1, text: 'today', range: { startMs: 750, endMs: 1100 }, confidence: 0.9, filler: false },
    ]);
    assertValid(words);
  });

  it('gives a zero-length word room up to the next word', () => {
    const words = normalizeWords([raw('Hello', [920, 920]), raw('my', [2440, 2600])], {
      durationMs: 5000,
    });
    expect(words[0]?.range).toEqual({ startMs: 920, endMs: 1000 });
    assertValid(words);
  });

  it('merges a zero-length word with no room into the word before', () => {
    const words = normalizeWords(
      [raw('to', [8000, 8080]), raw('day', [8080, 8080]), raw('ok', [8080, 8300])],
      { durationMs: 9000 },
    );
    expect(words.map((w) => w.text)).toEqual(['to day', 'ok']);
    assertValid(words);
  });

  it('trims the earlier word when two overlap', () => {
    const words = normalizeWords([raw('a', [100, 500]), raw('b', [400, 800])], {
      durationMs: 5000,
    });
    expect(words.map((w) => w.range)).toEqual([
      { startMs: 100, endMs: 400 },
      { startMs: 400, endMs: 800 },
    ]);
    assertValid(words);
  });

  it('moves a word that starts with or before the previous word to after it', () => {
    const words = normalizeWords([raw('a', [100, 500]), raw('b', [100, 900])], {
      durationMs: 5000,
    });
    expect(words.map((w) => w.range)).toEqual([
      { startMs: 100, endMs: 500 },
      { startMs: 500, endMs: 900 },
    ]);
  });

  it('rounds fractional times, sorts, and clamps to the clip', () => {
    const words = normalizeWords(
      [raw('late', [4990.6, 5400]), raw('first', [-20, 99.4]), raw('gone', [5100, 5200])],
      { durationMs: 5000 },
    );
    expect(words.map((w) => [w.text, w.range])).toEqual([
      ['first', { startMs: 0, endMs: 99 }],
      ['late gone', { startMs: 4991, endMs: 5000 }],
    ]);
    assertValid(words);
  });

  it('drops blank words and keeps a leading zero-length word for the next one', () => {
    const words = normalizeWords(
      [raw('  ', [0, 100]), raw('I', [200, 200]), raw('am', [200, 400])],
      { durationMs: 5000 },
    );
    expect(words.map((w) => [w.text, w.range])).toEqual([['I am', { startMs: 200, endMs: 400 }]]);
    assertValid(words);
  });

  it('produces a valid transcript from messy random words', () => {
    let seed = 7;
    const next = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const messy = Array.from({ length: 300 }, (_, k) => {
      const start = k * 100 + Math.round((next() - 0.5) * 300);
      return raw(`w${String(k)}`, [start, start + Math.round(next() * 250) - 50], next());
    });
    assertValid(normalizeWords(messy, { durationMs: 30_000 }));
  });
});
