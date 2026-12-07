import { describe, expect, it } from 'vitest';
import { formatForSpeech, formatLike, roundForSpeech } from './number-format.js';

describe('roundForSpeech', () => {
  it.each([
    [3_214_889, '3.2M'],
    [12_400_000, '12M'],
    [2000, '2,000'],
    [9999, '9,999'],
    [12_345, '12K'],
    [1_500_000_000, '1.5B'],
    [29, '29'],
    [3.25, '3.3'],
    [0.5, '0.5'],
    [-4200, '-4,200'],
  ])('%d → %s', (value, expected) => {
    expect(roundForSpeech(value)).toBe(expected);
  });
});

describe('formatForSpeech', () => {
  it('places units the way they are read', () => {
    expect(formatForSpeech(2000, 'USD')).toBe('$2,000');
    expect(formatForSpeech(1_200_000, '₹')).toBe('₹1.2M');
    expect(formatForSpeech(68, '%')).toBe('68%');
    expect(formatForSpeech(3, 'X')).toBe('3x');
    expect(formatForSpeech(12_000, 'users')).toBe('12K users');
    expect(formatForSpeech(-5, 'USD')).toBe('-$5');
  });
});

describe('formatLike', () => {
  it('shows a tweened value in the scale and precision it lands on', () => {
    expect(formatLike(1_600_000, 3_200_000)).toBe('1.6M');
    expect(formatLike(0, 3_200_000)).toBe('0M');
    expect(formatLike(1234.5, 2000, 'USD')).toBe('$1,235');
  });
});
