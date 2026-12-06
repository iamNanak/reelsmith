import { describe, expect, it } from 'vitest';
import { normaliseWord } from './normalise-text.js';

describe('normaliseWord', () => {
  it('ignores case and punctuation', () => {
    expect(normaliseWord('Store.')).toBe('store');
    expect(normaliseWord('“Um,”')).toBe('um');
    expect(normaliseWord("don't")).toBe('dont');
  });

  it('keeps digits', () => {
    expect(normaliseWord('100%')).toBe('100');
  });

  it('keeps Devanagari vowel signs and treats NFC and NFD the same', () => {
    expect(normaliseWord('नमस्ते।')).toBe('नमस्ते');
    expect(normaliseWord('Café'.normalize('NFD'))).toBe(normaliseWord('café'));
  });
});
