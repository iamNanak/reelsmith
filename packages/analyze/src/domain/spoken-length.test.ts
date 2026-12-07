import { describe, expect, it } from 'vitest';
import { integerWordCount, spokenWordCount } from './spoken-length.js';

describe('spokenWordCount', () => {
  it('counts a plain word, with or without punctuation, as one', () => {
    expect(['story', 'Hello,', '"quote."', "don't", '(aside)'].map(spokenWordCount)).toEqual([
      1, 1, 1, 1, 1,
    ]);
  });

  it('reads whole numbers out the long way', () => {
    expect(spokenWordCount('7')).toBe(1); // seven
    expect(spokenWordCount('42')).toBe(1); // forty-two
    expect(spokenWordCount('305')).toBe(3); // three hundred five
    expect(spokenWordCount('1,250')).toBe(5); // one thousand two hundred fifty
    expect(spokenWordCount('1,000,000')).toBe(2); // one million
    expect(spokenWordCount('1,00,000')).toBe(3); // one hundred thousand (Indian grouping)
    expect(spokenWordCount('10,000+')).toBe(2); // ten thousand
  });

  it('reads four-digit years in pairs', () => {
    expect(spokenWordCount('2026')).toBe(2); // twenty twenty-six
    expect(spokenWordCount('1999.')).toBe(2); // nineteen ninety-nine
    expect(spokenWordCount('2005')).toBe(3); // two thousand five
    expect(spokenWordCount('1990s')).toBe(2); // nineteen nineties
  });

  it('adds the spoken words for decimals, currency, percent and multiples', () => {
    expect(spokenWordCount('2.5')).toBe(3); // two point five
    expect(spokenWordCount('40%')).toBe(2); // forty percent
    expect(spokenWordCount('3x')).toBe(2); // three times
    expect(spokenWordCount('$5')).toBe(2); // five dollars
    expect(spokenWordCount('$3.5M')).toBe(5); // three point five million dollars
    expect(spokenWordCount('₹500')).toBe(3); // five hundred rupees
    expect(spokenWordCount('1st')).toBe(1); // first
  });

  it('counts the pieces of joined words and reads a number range with "to"', () => {
    expect(spokenWordCount('state-of-the-art')).toBe(4);
    expect(spokenWordCount('2019–2026')).toBe(5); // twenty nineteen to twenty twenty-six
    expect(spokenWordCount('24/7')).toBe(2);
    expect(spokenWordCount('COVID-19')).toBe(2);
    expect(spokenWordCount('iPhone15')).toBe(2);
  });

  it('reads Devanagari digits like ASCII digits and Devanagari words as one each', () => {
    expect(spokenWordCount('२०२६')).toBe(2);
    expect(['नमस्ते', 'दुनिया।', 'है'].map(spokenWordCount)).toEqual([1, 1, 1]);
  });

  it('gives nothing to say to punctuation and emoji on their own', () => {
    expect(['—', '।', '...', '🚀', '🔥🔥', '❤️'].map(spokenWordCount)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(spokenWordCount('fire🔥')).toBe(1);
  });

  it('reads leading zeros and very long digit strings digit by digit', () => {
    expect(spokenWordCount('007')).toBe(3);
    expect(spokenWordCount('1234567890123456')).toBe(16);
  });
});

describe('integerWordCount', () => {
  it('counts English number words', () => {
    expect([0, 19, 99, 100, 101, 1000, 2_000_017, 1e9].map(integerWordCount)).toEqual([
      1, 1, 1, 2, 3, 2, 3, 2,
    ]);
  });
});
