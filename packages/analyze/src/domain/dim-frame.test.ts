import { describe, expect, it } from 'vitest';
import {
  brightenDim,
  DIM_P99_LUMA,
  EMPTY_MASK_SHARE,
  isEmptyMask,
  lumaP99,
  MAX_GAIN,
  personShare,
} from './dim-frame.js';

const gray = (value: number, pixels = 100) => new Uint8Array(pixels * 3).fill(value);

describe('personShare / isEmptyMask', () => {
  it('counts pixels at 128 or above', () => {
    expect(personShare(new Uint8Array([0, 127, 128, 255]))).toBe(0.5);
  });

  it('calls a mask empty below the share threshold', () => {
    const mask = new Uint8Array(10_000);
    mask.fill(255, 0, Math.floor(10_000 * EMPTY_MASK_SHARE) - 1);
    expect(isEmptyMask(mask)).toBe(true);
    mask.fill(255, 0, 100);
    expect(isEmptyMask(mask)).toBe(false);
  });

  it('treats a zero-length mask as empty', () => {
    expect(personShare(new Uint8Array())).toBe(0);
  });
});

describe('lumaP99', () => {
  it('reads the 99th-percentile luma', () => {
    const frame = gray(10);
    frame.fill(200, 0, 3); // one bright pixel in a hundred: still at or under p99
    expect(lumaP99(frame)).toBe(10);
  });

  it('weights green most (Rec. 601)', () => {
    expect(lumaP99(new Uint8Array([0, 255, 0]))).toBe(150);
  });
});

describe('brightenDim', () => {
  it('leaves frames at or above the dim threshold alone', () => {
    expect(brightenDim(gray(DIM_P99_LUMA))).toBeUndefined();
  });

  it('stretches a dim frame so its 99th percentile reaches 255', () => {
    const out = brightenDim(gray(64));
    expect(out?.[0]).toBe(255);
  });

  it('caps the gain, so black stays black and near-black stays dark', () => {
    expect(brightenDim(gray(0))?.[0]).toBe(0);
    expect(brightenDim(gray(10))?.[0]).toBe(10 * MAX_GAIN);
  });

  it('never changes the frame it is given', () => {
    const frame = gray(20);
    brightenDim(frame);
    expect(frame[0]).toBe(20);
  });
});
