import { describe, expect, it } from 'vitest';
import { hasTransparency } from './mask-check.js';

describe('hasTransparency', () => {
  it('is false when every alpha is 255 (no mask)', () => {
    expect(hasTransparency(new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255]))).toBe(false);
  });

  it('is true when any pixel is not fully opaque', () => {
    expect(hasTransparency(new Uint8Array([0, 0, 0, 255, 0, 0, 0, 254]))).toBe(true);
  });
});
