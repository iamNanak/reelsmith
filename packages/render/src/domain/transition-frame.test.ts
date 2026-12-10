import { describe, expect, it } from 'vitest';
import { transitionPixels, zoomedView } from './transition-frame.js';

const frame = { width: 2, height: 1, data: new Uint8Array([10, 20, 30, 255, 40, 50, 60, 0]) };

describe('transitionPixels', () => {
  it('returns the same buffer when the look does nothing', () => {
    expect(transitionPixels(frame, {})).toBe(frame.data);
    expect(transitionPixels(frame, { zoom: 1.2 })).toBe(frame.data);
  });

  it('applies the flash', () => {
    const out = transitionPixels(frame, { flash: { colour: [0, 0, 0], amount: 1 } });
    expect([...out]).toEqual([0, 0, 0, 255, 0, 0, 0, 0]);
  });
});

describe('zoomedView', () => {
  it('scales the whole frame about its centre', () => {
    expect(zoomedView(undefined, { width: 100, height: 200 }, 2)).toEqual({
      x: 25,
      y: 50,
      width: 50,
      height: 100,
    });
  });

  it('scales an existing camera view about its own centre, and leaves zoom 1 alone', () => {
    const view = { x: 10, y: 10, width: 40, height: 80 };
    expect(zoomedView(view, { width: 100, height: 200 }, 2)).toEqual({
      x: 20,
      y: 30,
      width: 20,
      height: 40,
    });
    expect(zoomedView(view, { width: 100, height: 200 }, 1)).toBe(view);
  });
});
