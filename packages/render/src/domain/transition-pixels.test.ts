import { describe, expect, it } from 'vitest';
import { blendTowards, boxBlur, glitch, shiftX, type Pixels } from './transition-pixels.js';

/** A width × 1 strip; `pixel(x)` gives each RGBA. */
function strip(width: number, pixel: (x: number) => number[], height = 1): Pixels {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) data.set(pixel(x), (y * width + x) * 4);
  return { width, height, data };
}

describe('blendTowards', () => {
  it('moves colour, keeps alpha, never touches the input', () => {
    const src = strip(1, () => [100, 0, 200, 40]);
    const out = blendTowards(src, [255, 255, 255], 0.5);
    expect([...out]).toEqual([178, 128, 228, 40]);
    expect([...src.data]).toEqual([100, 0, 200, 40]);
  });
});

describe('boxBlur', () => {
  it('leaves a flat picture flat and keeps alpha', () => {
    const src = strip(8, () => [50, 60, 70, 9], 4);
    expect([...boxBlur(src, { x: 2, y: 2 })]).toEqual([...src.data]);
  });

  it('softens a hard edge', () => {
    const src = strip(10, (x) => (x < 5 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const out = boxBlur(src, { x: 2, y: 0 });
    expect(out[4 * 4]).toBeGreaterThan(0);
    expect(out[5 * 4]).toBeLessThan(255);
    expect(out[3]).toBe(255);
  });
});

describe('shiftX', () => {
  it('moves the picture and its alpha, repeating the border into the gap', () => {
    const src = strip(4, (x) => [x * 10, 0, 0, x]);
    const out = shiftX(src, 1);
    expect([out[0], out[4], out[8], out[12]]).toEqual([0, 0, 10, 20]);
    expect([out[3], out[7], out[11], out[15]]).toEqual([0, 0, 1, 2]);
  });
});

describe('glitch', () => {
  it('splits red right and blue left, green and alpha in place', () => {
    const src = strip(5, (x) => [x * 10, x * 10, x * 10, x]);
    const out = glitch(src, { splitPx: 1, bands: [] });
    expect([out[8], out[9], out[10], out[11]]).toEqual([10, 20, 30, 2]);
  });

  it('moves whole bands', () => {
    const src = strip(5, (x) => [x, x, x, 255], 2);
    const out = glitch(src, { splitPx: 0, bands: [{ y: 1, height: 1, dx: 2 }] });
    expect(out[4 * 4]).toBe(4);
    expect(out[(5 + 4) * 4]).toBe(2);
  });
});
