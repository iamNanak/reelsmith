import { describe, expect, it } from 'vitest';
import { alignTakes, wordSimilarity } from './take-match.js';

describe('wordSimilarity', () => {
  it('scores equal words 1, the same stem 0.8 and unrelated words 0', () => {
    expect(wordSimilarity('show', 'show')).toBe(1);
    expect(wordSimilarity('tricks', 'trickster')).toBe(0.8);
    expect(wordSimilarity('cat', 'house')).toBe(0);
  });

  it('accepts a close spelling (character ratio of at least 0.72)', () => {
    expect(wordSimilarity('colour', 'color')).toBeGreaterThan(0.72);
  });
});

describe('alignTakes', () => {
  it('lines up a take with a stumble against a clean take', () => {
    const clean = ['today', 'i', 'want', 'to', 'show', 'you'];
    const stumbled = ['today', 'i', 'i', 'want', 'to', 'show', 'you'];
    const { pairs } = alignTakes(clean, stumbled);
    expect(pairs.filter((pair) => pair.matched)).toHaveLength(6);
    expect(pairs.some((pair) => pair.a === undefined)).toBe(true);
  });

  it('finds the shared part of a partial take', () => {
    const { pairs, score } = alignTakes(['so', 'today', 'i'], ['so', 'today', 'i', 'want']);
    expect(pairs.map((pair) => [pair.a, pair.b])).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
    ]);
    expect(score).toBe(6);
  });

  it('returns no pairs when nothing matches', () => {
    expect(alignTakes(['alpha'], ['omega']).pairs).toEqual([]);
  });
});
