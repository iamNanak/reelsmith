// Cases ported from MakeMyClip/editor tests/timeline-transcript.test.ts (MIT, Copyright (c)
// 2026 MakeMyClip); modified for Reelsmith, see retakes.ts.
import { describe, expect, it } from 'vitest';
import { findRetakes, retakeKey } from './retakes.js';

function said(texts: string[], from = 0) {
  return texts.map((text, k) => ({ i: from + k, text }));
}

describe('findRetakes', () => {
  it('finds a phrase said twice in a row and reports the earlier take', () => {
    const words = said([
      'So,',
      'today',
      'I',
      'want',
      'to',
      'show,',
      'I',
      'want',
      'to',
      'show',
      'you',
    ]);
    expect(findRetakes(words)).toEqual([{ fromIndex: 2, toIndex: 5, text: 'I want to show,' }]);
  });

  it('ignores a single repeated word, and matches across case and punctuation', () => {
    expect(findRetakes(said(['very', 'very', 'good']))).toEqual([]);
    expect(findRetakes(said(['no', 'no', 'no', 'no']))).toEqual([]);
    expect(findRetakes(said(['very', 'very', 'very', 'very', 'good']))).toEqual([]);
    expect(findRetakes(said(['The', 'plan.', 'the', 'plan', 'works']))).toEqual([
      { fromIndex: 0, toIndex: 1, text: 'The plan.' },
    ]);
  });

  it('keeps the transcript index of each word', () => {
    expect(findRetakes(said(['go', 'now', 'go', 'now'], 40))).toEqual([
      { fromIndex: 40, toIndex: 41, text: 'go now' },
    ]);
  });

  it('finds romanised Hinglish retakes', () => {
    expect(findRetakes(said(['Aaj', 'hum,', 'aaj', 'hum', 'baat', 'karenge']))).toEqual([
      { fromIndex: 0, toIndex: 1, text: 'Aaj hum,' },
    ]);
  });

  it('finds Devanagari retakes, keeping vowel signs apart', () => {
    expect(findRetakes(said(['मैं', 'कहना,', 'मैं', 'कहना', 'चाहता', 'हूँ।']))).toEqual([
      { fromIndex: 0, toIndex: 1, text: 'मैं कहना,' },
    ]);
    // Only the vowel signs differ: different words, not a retake.
    expect(findRetakes(said(['काम', 'कर', 'कम', 'कर']))).toEqual([]);
  });

  it('never matches words that are only punctuation', () => {
    expect(findRetakes(said(['—', '...', '—', '...']))).toEqual([]);
  });
});

describe('retakeKey', () => {
  it('folds case and punctuation and composes to NFC', () => {
    expect(retakeKey('Show,')).toBe('show');
    expect(retakeKey('हूँ।')).toBe('हूँ');
    expect(retakeKey('Café')).toBe(retakeKey('Café'));
  });
});
