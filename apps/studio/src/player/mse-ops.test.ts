import { describe, expect, it } from 'vitest';
import { spans, type BufferLike } from './mse-ops.js';

function buffer(ranges: [number, number][]): BufferLike {
  const buffered = {
    length: ranges.length,
    start: (i: number) => ranges[i]?.[0] ?? 0,
    end: (i: number) => ranges[i]?.[1] ?? 0,
  };
  return { buffered } as unknown as BufferLike;
}

describe('spans', () => {
  it('is true when one range holds the whole span', () => {
    expect(spans(buffer([[0, 12.1]]), { start: 6, end: 12 })).toBe(true);
  });

  it('is false for a gap, a partial range, or nothing buffered', () => {
    expect(
      spans(
        buffer([
          [0, 3],
          [4, 12],
        ]),
        { start: 0, end: 12 },
      ),
    ).toBe(false);
    expect(spans(buffer([[6, 9]]), { start: 6, end: 12 })).toBe(false);
    expect(spans(buffer([]), { start: 0, end: 1 })).toBe(false);
  });
});
