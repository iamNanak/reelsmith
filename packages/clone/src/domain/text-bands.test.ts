import { describe, expect, it } from 'vitest';
import { backgroundFrame, drawCaption, seeded } from '../../test/synthetic.js';
import { placeCaptions, readCaptionBands } from './caption-position.js';
import { findTextBands, strongestBand, type GrayFrame } from './text-bands.js';

const W = 216;
const H = 384;

describe('text bands', () => {
  it.each([0.25, 0.5, 0.7, 0.85])('finds a caption centred at %s', (yFraction) => {
    const band = strongestBand(drawCaption(backgroundFrame(W, H), { yFraction }));
    expect(band?.centerFraction).toBeCloseTo(yFraction, 1);
    expect(Math.abs((band?.centerFraction ?? 0) - yFraction)).toBeLessThan(0.02);
  });

  it('keeps two caption lines in one band', () => {
    const frame = drawCaption(backgroundFrame(W, H), { yFraction: 0.65, lines: 2 });
    const bands = findTextBands(frame);
    expect(bands).toHaveLength(1);
    expect(bands[0]?.centerFraction).toBeCloseTo(0.65, 1);
  });

  it('finds nothing in footage without text', () => {
    expect(findTextBands(backgroundFrame(W, H))).toEqual([]);
  });

  it('finds nothing in uniform noise (texture everywhere is not a text band)', () => {
    const random = seeded(9);
    const pixels = Uint8Array.from({ length: W * H }, () => Math.round(random() * 255));
    expect(findTextBands({ width: W, height: H, pixels })).toEqual([]);
  });

  it('rejects a block too tall to be captions', () => {
    const frame = drawCaption(backgroundFrame(W, H), { yFraction: 0.5, lineFraction: 0.3 });
    expect(findTextBands(frame)).toEqual([]);
  });

  it('picks the band with more text', () => {
    const frame = drawCaption(backgroundFrame(W, H), { yFraction: 0.72, lines: 2 });
    drawCaption(frame, { yFraction: 0.1, lineFraction: 0.015 });
    expect(strongestBand(frame)?.centerFraction).toBeCloseTo(0.72, 1);
  });
});

describe('caption placement across reels', () => {
  const frames = (count: number, yFraction?: number): GrayFrame[] =>
    Array.from({ length: count }, (_, index) => {
      const frame = backgroundFrame(W, H, index + 1);
      return yFraction === undefined ? frame : drawCaption(frame, { yFraction });
    });

  it('takes the median centre over every reel', () => {
    const reels = [
      readCaptionBands(frames(6, 0.7)),
      readCaptionBands(frames(6, 0.72)),
      readCaptionBands([...frames(2, 0.2), ...frames(4)]),
    ];
    const placement = placeCaptions(reels);
    expect(placement?.yFraction).toBeGreaterThan(0.68);
    expect(placement?.yFraction).toBeLessThan(0.74);
    expect(placement?.hitRatio).toBeCloseTo(14 / 18, 2);
  });

  it('is undefined when too few frames show text', () => {
    const reels = [readCaptionBands([...frames(1, 0.7), ...frames(9)])];
    expect(placeCaptions(reels)).toBeUndefined();
    expect(placeCaptions([])).toBeUndefined();
  });
});
