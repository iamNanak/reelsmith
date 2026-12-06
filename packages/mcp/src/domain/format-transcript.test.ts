import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  estimateTokens,
  formatTranscript,
  PAGE_TOKEN_BUDGET,
  paginate,
  transcriptLines,
} from './format-transcript.js';

function word(i: number, text: string, startMs: number): TranscriptWord {
  return { i, text, range: { startMs, endMs: startMs + 200 }, confidence: 0.9, filler: false };
}

describe('transcriptLines', () => {
  it('numbers words, marks fillers with ~ and stamps the line start', () => {
    const lines = transcriptLines([
      word(0, 'Nobody', 0),
      word(1, 'tells', 250),
      { ...word(2, 'um', 500), filler: true },
    ]);
    expect(lines).toEqual(['[0.0s] 0:Nobody 1:tells 2:~um']);
  });

  it('starts a new line after a 1 s pause', () => {
    const lines = transcriptLines([word(0, 'Hi', 400), word(1, 'there', 2000)]);
    expect(lines).toEqual(['[0.4s] 0:Hi', '[2.0s] 1:there']);
  });

  it('starts a new line every 12 words', () => {
    const words = Array.from({ length: 13 }, (_, i) => word(i, 'w', i * 250));
    expect(transcriptLines(words)).toHaveLength(2);
  });
});

describe('estimateTokens', () => {
  it('counts Latin text at about 3 characters per token', () => {
    expect(estimateTokens('abcdef')).toBe(2);
  });

  it('counts each Devanagari character as a token', () => {
    expect(estimateTokens('नमस्ते')).toBe(6);
    expect(estimateTokens('नमस्ते abc')).toBe(6 + 2);
  });
});

describe('paginate and formatTranscript', () => {
  it('keeps a short transcript on one page', () => {
    const page = formatTranscript([word(0, 'Nobody', 0)]);
    expect(page).toEqual({ text: '[0.0s] 0:Nobody', page: 1, pageCount: 1 });
  });

  it('pages a huge transcript at about 8k tokens without splitting lines', () => {
    const words = Array.from({ length: 6000 }, (_, i) => word(i, 'wonderful', i * 250));
    const first = formatTranscript(words, 1);
    expect(first.pageCount).toBeGreaterThan(1);
    expect(estimateTokens(first.text)).toBeLessThanOrEqual(PAGE_TOKEN_BUDGET);
    const last = formatTranscript(words, first.pageCount);
    expect(last.text.endsWith('5999:wonderful')).toBe(true);
  });

  it('fills fewer words per page for Devanagari', () => {
    const latin = Array.from({ length: 3000 }, (_, i) => word(i, 'namaste', i * 250));
    const hindi = Array.from({ length: 3000 }, (_, i) => word(i, 'नमस्ते', i * 250));
    expect(formatTranscript(hindi).pageCount).toBeGreaterThan(formatTranscript(latin).pageCount);
  });

  it('clamps an out-of-range page', () => {
    expect(formatTranscript([word(0, 'a', 0)], 9).page).toBe(1);
    expect(formatTranscript([word(0, 'a', 0)], 0).page).toBe(1);
  });

  it('reports an empty transcript plainly', () => {
    expect(formatTranscript([]).text).toBe('(no speech found)');
  });

  it('never produces an empty page between full ones', () => {
    expect(paginate(['a', 'b'], 1)).toEqual([['a'], ['b']]);
  });
});
