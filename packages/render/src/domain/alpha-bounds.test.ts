import { describe, expect, it } from 'vitest';
import { alphaBounds, padAndClip, unionRect } from './alpha-bounds.js';

const SIZE = { width: 8, height: 6 };

function withInk(points: readonly (readonly [number, number])[]): Uint8Array {
  const data = new Uint8Array(SIZE.width * SIZE.height * 4);
  for (const [x, y] of points) data[(y * SIZE.width + x) * 4 + 3] = 1;
  return data;
}

describe('alphaBounds', () => {
  it('is undefined for a fully transparent layer', () => {
    expect(alphaBounds(withInk([]), SIZE)).toBeUndefined();
  });

  it('boxes every pixel with any alpha', () => {
    expect(
      alphaBounds(
        withInk([
          [2, 1],
          [5, 4],
          [3, 2],
        ]),
        SIZE,
      ),
    ).toEqual({ x: 2, y: 1, width: 4, height: 4 });
  });

  it('handles ink on the frame edges', () => {
    expect(
      alphaBounds(
        withInk([
          [0, 0],
          [7, 5],
        ]),
        SIZE,
      ),
    ).toEqual({ x: 0, y: 0, width: 8, height: 6 });
  });
});

describe('unionRect and padAndClip', () => {
  it('unions with undefined as the empty box', () => {
    const a = { x: 1, y: 1, width: 2, height: 2 };
    expect(unionRect(undefined, a)).toEqual(a);
    expect(unionRect(a, undefined)).toEqual(a);
    expect(unionRect(a, { x: 4, y: 0, width: 1, height: 1 })).toEqual({
      x: 1,
      y: 0,
      width: 4,
      height: 3,
    });
  });

  it('pads and clips to the frame', () => {
    expect(padAndClip({ x: 1, y: 2, width: 3, height: 2 }, 2, SIZE)).toEqual({
      x: 0,
      y: 0,
      width: 6,
      height: 6,
    });
    expect(padAndClip({ x: 20, y: 0, width: 3, height: 2 }, 1, SIZE)).toBeUndefined();
  });
});
