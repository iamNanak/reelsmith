import { describe, expect, it } from 'vitest';
import { deepEqual } from './deep-equal.js';

describe('deepEqual', () => {
  it('compares nested records and arrays by value', () => {
    expect(deepEqual({ a: [1, { b: 'x' }] }, { a: [1, { b: 'x' }] })).toBe(true);
    expect(deepEqual({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });

  it('treats a missing key and an undefined one as equal', () => {
    expect(deepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
  });

  it('never equates an array with a record or a value with undefined', () => {
    expect(deepEqual([], {})).toBe(false);
    expect(deepEqual(undefined, { moves: [] })).toBe(false);
    expect(deepEqual(null, undefined)).toBe(false);
  });
});
