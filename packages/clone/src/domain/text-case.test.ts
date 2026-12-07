import { describe, expect, it } from 'vitest';
import { classifyCase, wordsPerLine } from './text-case.js';

describe('classifyCase', () => {
  it.each([
    [['THIS IS HUGE', 'WAIT FOR IT'], 'upper'],
    [['this is huge', 'wait for it'], 'lower'],
    [['This is huge', 'Wait for it, I said'], 'sentence'],
    [['This Is Huge', 'Wait For It'], 'mixed'],
    [['THIS IS', 'wait for it', 'This is it'], 'mixed'],
  ] as const)('%j is %s', (lines, expected) => {
    expect(classifyCase(lines)).toBe(expected);
  });

  it('lets a few lines disagree', () => {
    expect(classifyCase(['WOW', 'NO WAY', 'OK', 'so cool', 'LET’S GO'])).toBe('upper');
  });

  it('is undefined with no letters', () => {
    expect(classifyCase(['123', '🔥🔥'])).toBeUndefined();
    expect(classifyCase([])).toBeUndefined();
  });
});

describe('wordsPerLine', () => {
  it('is the median count of words with letters, clamped to 1–12', () => {
    expect(wordsPerLine(['one two', 'one two three', 'one 🔥 two three four'])).toBe(3);
    expect(wordsPerLine(['a b c d e f g h i j k l m n o'])).toBe(12);
    expect(wordsPerLine(['🔥'])).toBeUndefined();
  });
});
