import { describe, expect, it } from 'vitest';
import { detectBand, frameInsets, type GrayFrame } from './bar-detect.js';

/* Sample frames are 60×100 (display 1080×1800: 18 display px per sample px). */
const W = 60;
const H = 100;
const DISPLAY = { width: 1080, height: 1800 };

interface Paint {
  readonly bar: number;
  readonly top: number;
  readonly bottom: number;
  readonly left?: number;
  readonly right?: number;
  /** Picture pixel at (x, y); a busy pattern by default. */
  readonly picture?: (x: number, y: number) => number;
}

const busy = (x: number, y: number): number => 60 + ((x * 7 + y * 13) % 120);

function frame(paint: Paint): GrayFrame {
  const data = new Uint8Array(W * H);
  const left = paint.left ?? 0;
  const right = paint.right ?? 0;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const inBar = y < paint.top || y >= H - paint.bottom || x < left || x >= W - right;
      data[y * W + x] = inBar ? paint.bar : (paint.picture ?? busy)(x, y);
    }
  }
  return { width: W, height: H, data };
}

const frames = (count: number, paint: Paint): GrayFrame[] =>
  Array.from({ length: count }, () => frame(paint));

describe('frameInsets', () => {
  it('measures white bars above and below the picture', () => {
    expect(frameInsets(frame({ bar: 250, top: 34, bottom: 34 }))).toEqual({
      top: 34,
      bottom: 34,
      left: 0,
      right: 0,
    });
  });

  it('measures black pillar bars', () => {
    expect(frameInsets(frame({ bar: 8, top: 0, bottom: 0, left: 12, right: 12 }))).toEqual({
      top: 0,
      bottom: 0,
      left: 12,
      right: 12,
    });
  });

  it('rejects a frame that is all bar (a fade to black)', () => {
    expect(frameInsets(frame({ bar: 0, top: 0, bottom: 0, picture: () => 0 }))).toBeUndefined();
  });

  it('never takes a mid-grey flat edge for a bar', () => {
    expect(frameInsets(frame({ bar: 128, top: 30, bottom: 30 }))).toEqual({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
    });
  });
});

describe('detectBand', () => {
  it('finds the picture band, one sample pixel in from each bar, on even pixels', () => {
    // Bars 34 rows (612 px); the band starts one row further in: 35 × 18 = 630.
    expect(detectBand(frames(12, { bar: 250, top: 34, bottom: 34 }), DISPLAY)).toEqual({
      x: 0,
      y: 630,
      width: 1080,
      height: 540,
    });
  });

  it('returns undefined for a clip that fills its frame', () => {
    expect(detectBand(frames(12, { bar: 250, top: 0, bottom: 0 }), DISPLAY)).toBeUndefined();
  });

  it('ignores a bar on one side only (a bright sky, not a letterbox)', () => {
    expect(detectBand(frames(12, { bar: 255, top: 20, bottom: 0 }), DISPLAY)).toBeUndefined();
  });

  it('ignores a one-row encoder border', () => {
    expect(detectBand(frames(12, { bar: 0, top: 1, bottom: 1 }), DISPLAY)).toBeUndefined();
  });

  it('keeps the true bars when a few frames have a dark picture edge', () => {
    const steady = frames(9, { bar: 0, top: 34, bottom: 34 });
    const dark = frames(3, { bar: 0, top: 50, bottom: 34 });
    expect(detectBand([...steady, ...dark], DISPLAY)?.y).toBe(630);
  });

  it('gives up when the bars do not hold across the clip', () => {
    const mixed = [
      ...frames(4, { bar: 0, top: 34, bottom: 34 }),
      ...frames(4, { bar: 0, top: 10, bottom: 10 }),
      ...frames(4, { bar: 0, top: 0, bottom: 0 }),
    ];
    expect(detectBand(mixed, DISPLAY)).toBeUndefined();
  });

  it('needs enough usable frames', () => {
    const fades = frames(10, { bar: 0, top: 0, bottom: 0, picture: () => 0 });
    const barred = frames(2, { bar: 0, top: 34, bottom: 34 });
    expect(detectBand([...fades, ...barred], DISPLAY)).toBeUndefined();
    expect(detectBand([], DISPLAY)).toBeUndefined();
  });
});
