import { describe, expect, it } from 'vitest';
import type { SeenTextLine } from '../ports/broll-library.port.js';
import { quoteBoxes, tooShortToFind } from './source-text-match.js';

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

  it('tolerates one misread word in the middle', () => {
    const lines = [line(0.2, 'alpha beta gamxa delta epsilon zeta eta theta')];
    const boxes = quoteBoxes('alpha beta gamma delta epsilon zeta eta theta', lines);
    expect(boxes).toHaveLength(1);
  });

  it('tolerates a misread first word', () => {
    const lines = [line(0.2, 'alpxa beta gamma delta epsilon zeta eta theta')];
    const boxes = quoteBoxes('alpha beta gamma delta epsilon zeta eta theta', lines);
    expect(boxes).toHaveLength(1);
  });

  it('does not jump to a common word far below a misread last word', () => {
    const body = Array.from({ length: 30 }, (_, i) => line(0.15 + i * 0.05, 'one two the'));
    const lines = [
      line(0.1, 'alpha beta gamma delta tho'),
      line(0.15, 'lorem'),
      line(0.2, 'ipsum'),
      ...body,
    ];
    const boxes = quoteBoxes('alpha beta gamma delta the', lines);
    expect(boxes).toHaveLength(1);
    expect(boxes?.[0]?.y).toBe(0.1);
  });

  it('stops at a gap of more than two lines after a misread last word', () => {
    const lines = [
      line(0.1, 'alpha beta gamma delta tho'),
      line(0.15, 'lorem'),
      line(0.2, 'ipsum'),
      line(0.25, 'the'),
    ];
    const boxes = quoteBoxes('alpha beta gamma delta the', lines);
    expect(boxes).toHaveLength(1);
    expect(boxes?.[0]?.y).toBe(0.1);
  });

  it('keeps a genuine one-word last line', () => {
    const lines = [line(0.1, 'alpha beta gamma delta'), line(0.15, 'epsilon'), line(0.2, 'zeta')];
    expect(quoteBoxes('alpha beta gamma delta epsilon', lines)).toHaveLength(2);
  });

  it('keeps Devanagari vowel signs so different words do not collide', () => {
    const lines = [
      line(
        0.2,
        '\u0935\u093F\u0915\u093F\u092A\u0940\u0921\u093F\u092F\u093E \u090F\u0915 \u092E\u0941\u0915\u094D\u0924 \u0915\u094B\u0936',
      ),
    ];
    expect(
      quoteBoxes(
        '\u0935\u093F\u0915\u093F\u092A\u0940\u0921\u093F\u092F\u093E \u090F\u0915 \u092E\u0941\u0915\u094D\u0924',
        lines,
      ),
    ).toHaveLength(1);
    // Same consonants, no vowel signs: must not match.
    expect(
      quoteBoxes('\u0935\u0915\u092A\u0921\u092F \u090F\u0915 \u092E\u0915\u0924', lines),
    ).toBeUndefined();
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

  it('tooShortToFind counts usable words like quoteBoxes', () => {
    expect(tooShortToFind('alpha beta')).toBe(true);
    expect(tooShortToFind('alpha — beta')).toBe(true);
    expect(tooShortToFind('alpha beta gamma')).toBe(false);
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
