import { describe, expect, it } from 'vitest';
import { countAt, formatCount, type HookCount } from './hook-count.js';

const base: HookCount = { from: 0, to: 100, grouping: 'western' };

describe('formatCount', () => {
  it('groups Indian style', () => {
    expect(formatCount(7271947, { ...base, prefix: '₹', grouping: 'indian' })).toBe('₹72,71,947');
    expect(formatCount(999, { ...base, grouping: 'indian' })).toBe('999');
    expect(formatCount(100000, { ...base, grouping: 'indian' })).toBe('1,00,000');
  });
  it('groups western style', () => {
    expect(formatCount(1234567, { ...base, prefix: '$' })).toBe('$1,234,567');
  });
  it('puts the sign before the prefix', () => {
    expect(formatCount(-4200, { ...base, prefix: '₹', grouping: 'indian' })).toBe('-₹4,200');
  });
  it('rounds to the decimals of to', () => {
    expect(formatCount(3.14159, { ...base, to: 12.5 })).toBe('3.1');
    expect(formatCount(3.14159, { ...base, to: 12.25 })).toBe('3.14');
    expect(formatCount(3.6, base)).toBe('4');
  });
  it('adds suffix and supports no grouping', () => {
    expect(formatCount(68, { ...base, suffix: '%' })).toBe('68%');
    expect(formatCount(7271947, { ...base, grouping: 'none' })).toBe('7271947');
  });
});

describe('countAt', () => {
  const samples = Array.from({ length: 101 }, (_, i) => i / 100);
  it('never passes to when rising, ends exactly on to', () => {
    const v = samples.map((p) => countAt(base, p));
    expect(Math.max(...v)).toBeLessThanOrEqual(100);
    expect(v[100]).toBe(100);
    expect(v[0]).toBe(0);
  });
  it('never passes to when falling', () => {
    const v = samples.map((p) => countAt({ ...base, from: 100, to: 0 }, p));
    expect(Math.min(...v)).toBeGreaterThanOrEqual(0);
    expect(v[100]).toBe(0);
  });
  it('clamps progress', () => {
    expect(countAt(base, 2)).toBe(100);
    expect(countAt(base, -1)).toBe(0);
  });
});
