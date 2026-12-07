import { describe, expect, it } from 'vitest';
import { normalizeWord, readNumber } from './spoken-numbers.js';

function read(sentence: string) {
  return readNumber(sentence.split(' ').map(normalizeWord), 0);
}

describe('readNumber', () => {
  it.each([
    ['3.2 million', 3_200_000, 2],
    ['$2,000.', 2000, 1],
    ['10k', 10_000, 1],
    ['1.5bn', 1_500_000_000, 1],
    ['three point two million', 3_200_000, 4],
    ['a hundred', 100, 2],
    ['two hundred and fifty', 250, 4],
    ['twenty-five', 25, 1],
    ['five thousand', 5000, 2],
  ])('%s → %d (%d words)', (text, value, length) => {
    expect(read(text)).toMatchObject({ value, length });
  });

  it('notes percentages, multiples, money and years', () => {
    expect(read('68%')).toMatchObject({ value: 68, percent: true });
    expect(read('68 %')).toMatchObject({ value: 68, percent: true, length: 2 });
    expect(read('sixty eight percent')).toMatchObject({ value: 68, percent: true, length: 3 });
    expect(read('3x')).toMatchObject({ value: 3, multiplier: true });
    expect(read('ten times')).toMatchObject({ value: 10, multiplier: true });
    expect(read('500 dollars')).toMatchObject({ value: 500, currency: true });
    expect(read('2019,')).toMatchObject({ value: 2019, year: true });
    expect(read('2,019')).toMatchObject({ year: false });
    expect(read('2019 million')).toMatchObject({ year: false });
  });

  it('is undefined for words that are not numbers', () => {
    expect(read('hello')).toBeUndefined();
    expect(read('a dog')).toBeUndefined();
  });
});
