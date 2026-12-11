import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { cropAt } from './crop-path.js';
import {
  bandSamples,
  centreFillPath,
  fillCrop,
  fillLayout,
  houseBand,
  houseLayout,
  type Fill,
} from './fill-frame.js';

const CANVAS = canvasSize('9:16');
/** The real-world case: a 1080×608 picture at y 656 inside a 1080×1920 white frame. */
const DISPLAY = { width: 1080, height: 1920 };
const BAND = { x: 0, y: 656, width: 1080, height: 608 };

describe('fillLayout', () => {
  it('draws a landscape band 2× its fit width, centred on a 9:16 canvas', () => {
    expect(fillLayout(DISPLAY, BAND, CANVAS)).toEqual({
      display: DISPLAY,
      band: BAND,
      picture: { width: 1080, height: 1216 },
      at: { x: 0, y: 352 },
    });
  });

  it('never scales past covering the canvas', () => {
    const tall = { x: 120, y: 0, width: 840, height: 1920 };
    const layout = fillLayout(DISPLAY, tall, CANVAS);
    expect(layout.picture).toEqual({ width: 1080, height: 1920 });
    expect(layout.at).toEqual({ x: 0, y: 0 });
  });
});

describe('houseLayout (white backdrop)', () => {
  it('keeps a 16:9 band horizontal as a 4:3 crop the full canvas width', () => {
    expect(houseLayout(DISPLAY, BAND, CANVAS)).toEqual({
      display: DISPLAY,
      band: BAND,
      picture: { width: 1080, height: 810 },
      at: { x: 0, y: 554 },
    });
  });

  it('never scales past covering the canvas', () => {
    const tall = { x: 120, y: 0, width: 840, height: 1920 };
    expect(houseLayout(DISPLAY, tall, CANVAS).picture).toEqual({ width: 1080, height: 1920 });
  });
});

describe('houseBand', () => {
  const LANDSCAPE = { width: 1920, height: 1080 };

  it('uses the detected bars when there are some', () => {
    expect(houseBand(BAND, DISPLAY, CANVAS)).toEqual(BAND);
  });

  it('takes a whole landscape frame as the picture on a portrait canvas', () => {
    expect(houseBand(undefined, LANDSCAPE, CANVAS)).toEqual({
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
    });
  });

  it('leaves a clip that already fits the canvas shape to the normal framing', () => {
    expect(houseBand(undefined, DISPLAY, CANVAS)).toBeUndefined();
    expect(houseBand(undefined, LANDSCAPE, canvasSize('16:9'))).toBeUndefined();
  });
});

describe('centreFillPath', () => {
  it('cuts the middle of the band scaled to the picture height', () => {
    const layout = fillLayout(DISPLAY, BAND, CANVAS);
    expect(centreFillPath(layout)).toEqual({
      scaled: { width: 2160, height: 1216 },
      start: { x: 540, y: 0 },
      moves: [],
    });
  });
});

describe('bandSamples', () => {
  it('re-expresses face boxes as fractions of the band', () => {
    const layout = fillLayout(DISPLAY, BAND, CANVAS);
    const box = { x: 0.5, y: 960 / 1920, w: 0.1, h: 304 / 1920 };
    const [sample] = bandSamples([{ atMs: 40, box }, { atMs: 80 }], layout);
    expect(sample?.box?.x).toBeCloseTo(0.5);
    expect(sample?.box?.y).toBeCloseTo(0.5);
    expect(sample?.box?.w).toBeCloseTo(0.1);
    expect(sample?.box?.h).toBeCloseTo(0.5);
    expect(bandSamples([{ atMs: 80 }], layout)).toEqual([{ atMs: 80 }]);
  });
});

describe('fillCrop', () => {
  const layout = fillLayout(DISPLAY, BAND, CANVAS);
  const fill: Fill = {
    layout,
    path: { ...centreFillPath(layout), moves: [{ startFrame: 2, frames: 0, dx: -100, dy: 0 }] },
  };

  /** Where a display point lands on the canvas through the crop render is given. */
  const land = (u: number, v: number, index: number) => {
    const c = fillCrop(fill, index);
    return { x: u * c.width - c.x, y: v * c.height - c.y };
  };

  /** The same point through the ffmpeg graph: cut the band, scale, crop, place. */
  const drawn = (u: number, v: number, index: number) => {
    const k = fill.path.scaled.width / BAND.width;
    const crop = cropAt(fill.path, index);
    return {
      x: (u * DISPLAY.width - BAND.x) * k - crop.x + layout.at.x,
      y: (v * DISPLAY.height - BAND.y) * k - crop.y + layout.at.y,
    };
  };

  it('maps display points exactly where the graph draws them, as the crop moves', () => {
    for (const index of [0, 5]) {
      for (const [u, v] of [
        [0.5, 0.5],
        [0.25, 0.4],
        [0.9, 0.6],
      ] as const) {
        const a = land(u, v, index);
        const b = drawn(u, v, index);
        expect(a.x).toBeCloseTo(b.x, 6);
        expect(a.y).toBeCloseTo(b.y, 6);
      }
    }
  });

  it('puts the band edges on the picture edges', () => {
    expect(land(0.5, BAND.y / DISPLAY.height, 0).y).toBeCloseTo(352);
    expect(land(0.5, (BAND.y + BAND.height) / DISPLAY.height, 0).y).toBeCloseTo(352 + 1216);
    expect(land(0.5, 0.5, 0).x).toBeCloseTo(540);
    expect(land(0.5, 0.5, 5).x).toBeCloseTo(640);
  });

  it('tells render where the sharp picture sits, so the camera stays inside it', () => {
    for (const index of [0, 5]) {
      expect(fillCrop(fill, index).picture).toEqual({ x: 0, y: 352, width: 1080, height: 1216 });
    }
  });
});
