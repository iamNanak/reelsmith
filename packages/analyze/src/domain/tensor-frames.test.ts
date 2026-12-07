import { describe, expect, it } from 'vitest';
import { alphasToGray, rgbToPlanar, rgbToPlanarBytes, rgbToSigned } from './tensor-frames.js';

describe('rgbToPlanar', () => {
  it('splits interleaved RGB into R, G and B planes scaled to 0–1', () => {
    const out = rgbToPlanar(new Uint8Array([255, 0, 51, 0, 255, 102]));
    [1, 0, 0, 1, 0.2, 0.4].forEach((value, i) => {
      expect(out[i]).toBeCloseTo(value, 6);
    });
  });
});

describe('rgbToSigned', () => {
  it('keeps the interleaved order and maps 0–255 to −1…1', () => {
    expect(Array.from(rgbToSigned(new Uint8Array([0, 255, 0])))).toEqual([-1, 1, -1]);
  });
});

describe('alphasToGray', () => {
  it('scales probabilities to 0–255, clamping values outside 0–1', () => {
    const out = alphasToGray(new Float32Array([0, 0.5, 1, -0.2, 1.7]));
    expect(Array.from(out)).toEqual([0, 128, 255, 0, 255]);
  });
});

describe('rgbToPlanarBytes', () => {
  it('splits into planes and keeps the 0–255 scale', () => {
    expect(Array.from(rgbToPlanarBytes(new Uint8Array([255, 0, 51, 0, 255, 102])))).toEqual([
      255, 0, 0, 255, 51, 102,
    ]);
  });
});
