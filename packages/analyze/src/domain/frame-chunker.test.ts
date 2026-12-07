import { describe, expect, it } from 'vitest';
import { createFrameChunker } from './frame-chunker.js';

describe('createFrameChunker', () => {
  it('returns whole frames across chunk boundaries and holds the rest back', () => {
    const chunker = createFrameChunker(3);
    expect(chunker.push(new Uint8Array([1, 2]))).toEqual([]);
    expect(chunker.pending()).toBe(2);
    const frames = chunker.push(new Uint8Array([3, 4, 5, 6, 7]));
    expect(frames.map((frame) => Array.from(frame))).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
    expect(chunker.pending()).toBe(1);
  });

  it('returns frames that stay valid after later pushes', () => {
    const chunker = createFrameChunker(2);
    const [first] = chunker.push(new Uint8Array([9, 8]));
    chunker.push(new Uint8Array([1, 1]));
    expect(Array.from(first ?? [])).toEqual([9, 8]);
  });

  it('rejects a frame size that is not a positive integer (a bug in the caller)', () => {
    expect(() => createFrameChunker(0)).toThrow(RangeError);
    expect(() => createFrameChunker(1.5)).toThrow(RangeError);
  });
});
