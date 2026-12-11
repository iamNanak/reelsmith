import { describe, expect, it } from 'vitest';
import { fullWidthRect, letterboxTrim, runIndexAt, runTiming } from './broll-run.js';

/** A grey picture with black bars of the given sizes. */
function barred(size: { width: number; height: number }, bars: { top: number; left: number }) {
  const data = new Uint8Array(size.width * size.height * 4);
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const bar =
        y < bars.top || y >= size.height - bars.top || x < bars.left || x >= size.width - bars.left;
      data.set(bar ? [0, 0, 0, 255] : [128, 128, 128, 255], (y * size.width + x) * 4);
    }
  }
  return { ...size, data };
}

describe('runTiming', () => {
  it('shares the window evenly by default', () => {
    expect(runTiming({ count: 4, windowMs: 3200 })).toEqual({ firstMs: 800, holdMs: 800 });
  });

  it('cuts the first hold to firstMaxMs and shares the rest', () => {
    expect(runTiming({ count: 2, windowMs: 6000, firstMaxMs: 2000 })).toEqual({
      firstMs: 2000,
      holdMs: 4000,
    });
  });

  it('keeps every hold at 600 ms or more, and a given holdMs as is', () => {
    expect(runTiming({ count: 10, windowMs: 3000 })).toEqual({ firstMs: 600, holdMs: 600 });
    expect(runTiming({ count: 3, windowMs: 9000, holdMs: 1000 })).toEqual({
      firstMs: 1000,
      holdMs: 1000,
    });
  });
});

describe('runIndexAt', () => {
  const timing = { firstMs: 2000, holdMs: 1000 };
  it('walks the pictures in turn and keeps the last to the end', () => {
    expect([0, 1999, 2000, 2999, 3000, 9000].map((t) => runIndexAt(timing, 3, t))).toEqual([
      0, 0, 1, 1, 2, 2,
    ]);
    expect(runIndexAt(timing, 1, 5000)).toBe(0);
  });
});

describe('letterboxTrim', () => {
  it('cuts black bars off every edge', () => {
    expect(letterboxTrim(barred({ width: 160, height: 90 }, { top: 10, left: 6 }))).toEqual({
      x: 6,
      y: 10,
      width: 148,
      height: 70,
    });
  });

  it('keeps a picture with no bars, and an all-black one, whole', () => {
    const whole = { x: 0, y: 0, width: 40, height: 30 };
    expect(letterboxTrim(barred({ width: 40, height: 30 }, { top: 0, left: 0 }))).toEqual(whole);
    expect(letterboxTrim(barred({ width: 40, height: 30 }, { top: 15, left: 0 }))).toEqual(whole);
  });
});

describe('fullWidthRect', () => {
  const area = { x: 0, y: 0, width: 1080, height: 1920 };
  it('fills the width with a large enough picture, a little above the middle', () => {
    expect(fullWidthRect(area, { width: 1920, height: 1080 }, 1.3)).toEqual({
      x: 0,
      y: 560,
      width: 1080,
      height: 608,
    });
  });

  it('never blows a small picture up past the cap', () => {
    const rect = fullWidthRect(area, { width: 600, height: 400 }, 1.3);
    expect(rect).toMatchObject({ width: 780, height: 520, x: 150 });
  });

  it('keeps a tall picture inside the area', () => {
    const rect = fullWidthRect(area, { width: 1000, height: 4000 }, 1.3);
    expect(rect).toMatchObject({ height: 1920, width: 480, y: 0 });
  });
});
