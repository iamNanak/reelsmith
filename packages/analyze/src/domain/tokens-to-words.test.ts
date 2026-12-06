import { describe, expect, it } from 'vitest';
import { tokensToWords, type RawToken } from './tokens-to-words.js';

const utf8 = new TextEncoder();

function token(text: string, [startMs, endMs]: [number, number], extra: Partial<RawToken> = {}) {
  return { bytes: utf8.encode(text), startMs, endMs, p: 0.9, ...extra };
}

/** Splits one string's UTF-8 bytes into tokens at the given byte offsets. */
function byteTokens(text: string, cuts: number[], startMs: number): RawToken[] {
  const bytes = utf8.encode(text);
  const edges = [0, ...cuts, bytes.length];
  return edges.slice(1).map((end, k) => ({
    bytes: bytes.slice(edges[k], end),
    startMs: startMs + k * 10,
    endMs: startMs + k * 10 + 10,
    p: 0.5,
  }));
}

describe('tokensToWords', () => {
  it('joins sub-word tokens and starts a word at each leading space', () => {
    const words = tokensToWords([
      token(' Hello', [40, 500]),
      token(',', [500, 690]),
      token(' I', [690, 790]),
      token("'m", [790, 980]),
      token(' A', [980, 1080]),
      token('ish', [1080, 1370]),
    ]);
    expect(words.map((w) => w.text)).toEqual(['Hello,', "I'm", 'Aish']);
    expect(words[1]).toMatchObject({ startMs: 690, endMs: 980 });
  });

  it('drops whisper special tokens', () => {
    const words = tokensToWords([
      token('[_BEG_]', [0, 0]),
      token(' So', [40, 130]),
      token('[_TT_500]', [10_000, 10_000]),
      token('<|endoftext|>', [10_000, 10_000]),
    ]);
    expect(words.map((w) => w.text)).toEqual(['So']);
  });

  it('decodes Devanagari split mid-character across tokens without U+FFFD', () => {
    // "नहीं" is 12 bytes; cuts fall inside characters, and the space starts a token.
    const tokens = byteTokens(' नहीं हैं', [2, 6, 9, 13, 15], 1000);
    const words = tokensToWords(tokens);
    expect(words.map((w) => w.text)).toEqual(['नहीं', 'हैं']);
    expect(words.some((w) => w.text.includes('�'))).toBe(false);
  });

  it('attaches stand-alone punctuation to the word before and drops leading punctuation', () => {
    const words = tokensToWords([
      token(' -', [0, 10]),
      token(' Yes', [10, 200]),
      token(' ।', [200, 300]),
    ]);
    expect(words.map((w) => w.text)).toEqual(['Yes।']);
    expect(words[0]).toMatchObject({ startMs: 10, endMs: 200 });
  });

  it('averages token probability into confidence, clamped to 0..1', () => {
    const words = tokensToWords([
      token(' Ya', [0, 100], { p: 0.2 }),
      token('kaan', [100, 200], { p: 0.6 }),
      token(' ok', [200, 300], { p: 1.2 }),
    ]);
    expect(words[0]?.confidence).toBeCloseTo(0.4);
    expect(words[1]?.confidence).toBe(1);
  });

  it('uses the DTW time as the word start when asked and available', () => {
    const tokens = [
      token(' Hello', [40, 440], { dtwMs: 920 }),
      token(' my', [1880, 2050], { dtwMs: 2440 }),
      token(' is', [2750, 2990]),
    ];
    const words = tokensToWords(tokens, { timing: 'dtw' });
    expect(words.map((w) => w.startMs)).toEqual([920, 2440, 2750]);
    expect(words[0]?.endMs).toBe(920);
  });

  it('starts a word on the first token even without a leading space', () => {
    expect(
      tokensToWords([token('Hi', [0, 100]), token(' there', [100, 200])]).map((w) => w.text),
    ).toEqual(['Hi', 'there']);
  });

  it('returns nothing for no tokens', () => {
    expect(tokensToWords([])).toEqual([]);
  });
});
