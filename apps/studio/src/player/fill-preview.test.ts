import { describe, expect, it } from 'vitest';
import { fillBoxes, grayOf } from './fill-preview.js';

const CANVAS = { width: 1080, height: 1920 };

describe('fillBoxes', () => {
  it('draws a barred 9:16 clip as the render does: the band twice "fit" size, centred', () => {
    // A 1080×1920 file with a 1080×608 picture in the middle (white bars above and below).
    const band = { x: 0, y: 656, width: 1080, height: 608 };
    const boxes = fillBoxes({ display: CANVAS, band, canvas: CANVAS });
    // fillLayout: fit 1 → zoom 2 → capped at cover (1920/608 ≈ 3.16): 2160 wide, cropped to 1080.
    expect(boxes.picture).toEqual({ left: 0, top: 18.33, width: 100, height: 63.33 });
    // The whole file, in % of the picture box, drawn 2× so its band fills the box, centred.
    expect(boxes.video).toEqual({ left: -50, top: -107.89, width: 200, height: 315.79 });
  });
});

describe('grayOf', () => {
  it('turns RGBA pixels into one luma byte each', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
    expect([...grayOf(rgba)]).toEqual([255, 0]);
  });
});
