import { describe, expect, it } from 'vitest';
import type { SeenTextLine } from '../ports/broll-library.port.js';
import { quoteBoxes } from './source-text-match.js';

const line = (y: number, text: string): SeenTextLine => ({
  x: 0.1,
  y,
  width: 0.8,
  height: 0.04,
  text,
  confidence: 0.95,
});

describe('quoteBoxes', () => {
  it('finds a one-line quote', () => {
    const lines = [line(0.1, 'Intro line of text here'), line(0.2, 'one two three four five six')];
    const boxes = quoteBoxes('three four five', lines);
    expect(boxes).toHaveLength(1);
    // "one two " is 8 of 27 chars; "three four five" ends at char 23 of 27.
    expect(boxes?.[0]?.x).toBeCloseTo(0.1 + (0.8 * 8) / 27, 2);
    expect(boxes?.[0]?.width).toBeCloseTo((0.8 * 15) / 27, 2);
    expect(boxes?.[0]?.y).toBe(0.2);
  });

  it('matches across a line break', () => {
    const lines = [line(0.2, 'the quick brown fox'), line(0.25, 'jumps over the lazy dog')];
    const boxes = quoteBoxes('brown fox jumps over the lazy', lines);
    expect(boxes).toHaveLength(2);
    expect(boxes?.[0]?.y).toBe(0.2);
    expect(boxes?.[1]?.y).toBe(0.25);
    expect(boxes?.[1]?.x).toBeCloseTo(0.1, 5);
  });

  it('joins a hyphenated line end', () => {
    const lines = [line(0.2, 'we saw an extra-'), line(0.25, 'ordinary result today')];
    const boxes = quoteBoxes('an extraordinary result', lines);
    expect(boxes).toHaveLength(2);
  });

  it('tolerates one misread word', () => {
    const lines = [line(0.2, 'alpha beta gamma delta epsilon zeta eta theta')];
    const boxes = quoteBoxes('alpha beta gamma delta epsilon zeta eta thota', lines);
    expect(boxes).toHaveLength(1);
  });

  it('matches curly and straight quotes', () => {
    const lines = [line(0.2, 'they said “it’s done” and left')];
    expect(quoteBoxes('"it\'s done" and left', lines)).toHaveLength(1);
  });

  it('returns undefined when under 80 percent match or quote is too short', () => {
    const lines = [line(0.2, 'alpha beta gamma delta epsilon')];
    expect(quoteBoxes('alpha xx yy zz epsilon', lines)).toBeUndefined();
    expect(quoteBoxes('alpha beta', lines)).toBeUndefined();
    expect(quoteBoxes('!!! ... ---', lines)).toBeUndefined();
  });

  it('picks the earliest shortest window when the phrase repeats', () => {
    const lines = [
      line(0.1, 'red green blue'),
      line(0.15, 'yellow'),
      line(0.4, 'red green blue yellow'),
      line(0.6, 'red green blue yellow'),
    ];
    const boxes = quoteBoxes('red green blue yellow', lines);
    expect(boxes).toHaveLength(1);
    expect(boxes?.[0]?.y).toBe(0.4);
  });
});
