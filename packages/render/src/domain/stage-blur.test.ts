import { describe, expect, it } from 'vitest';
import { stageBlur } from './stage-blur.js';

function frame(width: number, height: number, at: (x: number, y: number) => number[]) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set(at(x, y), (y * width + x) * 4);
  }
  return { width, height, data };
}

describe('stageBlur', () => {
  it('shrinks a 9:16 frame to 36 px across, keeping its shape, opaque', () => {
    const out = stageBlur(frame(1080, 1920, () => [10, 20, 30, 0]));
    expect([out.width, out.height]).toEqual([36, 64]);
    expect([...out.data.subarray(0, 4)]).toEqual([10, 20, 30, 255]);
  });

  it('keeps a flat colour flat and softens a hard edge into a ramp', () => {
    const edge = stageBlur(
      frame(360, 640, (x) => (x < 180 ? [0, 0, 0, 255] : [255, 255, 255, 255])),
    );
    const row = Array.from({ length: 36 }, (_, x) => edge.data[(32 * 36 + x) * 4] ?? 0);
    expect(row[0]).toBe(0);
    expect(row[35]).toBe(255);
    const middle = row.slice(16, 20);
    expect(middle.every((v) => v > 0 && v < 255)).toBe(true);
    expect(middle).toEqual([...middle].sort((a, b) => a - b));
  });
});
