import { describe, expect, it } from 'vitest';
import { lineMarks, MARKER } from './spoken-marks.js';

const reveal = (shown: Record<number, number>) => (word: number) => shown[word] ?? 0;

describe('lineMarks', () => {
  it('joins fully read words, spaces included, into one box', () => {
    expect(lineMarks('just 1.41 million yuan', 10, reveal({ 11: 1, 12: 1, 13: 1 }))).toEqual([
      { from: 5, to: 22, fill: MARKER },
    ]);
  });

  it('ends inside the word being read', () => {
    expect(lineMarks('just 1.41 million', 0, reveal({ 0: 1, 1: 1, 2: 0.5 }))).toEqual([
      { from: 0, to: 13.5, fill: MARKER },
    ]);
  });

  it('starts a new box after a word that is not read', () => {
    const marks = lineMarks('a b c d', 0, reveal({ 0: 1, 2: 1, 3: 1 }));
    expect(marks.map(({ from, to }) => [from, to])).toEqual([
      [0, 1],
      [4, 7],
    ]);
    expect(lineMarks('a b', 0, reveal({}))).toEqual([]);
  });
});
