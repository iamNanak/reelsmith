import { canvasSize, CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { captionBoxFor } from './caption-box.js';
import type { CaptionLayout } from './caption-layout.js';
import { captionLookFor, captionPaintFor } from './caption-paint.js';
import { frameLayout } from './frame-layout.js';

function pageOf(lines: number, fontPx: number): CaptionLayout {
  const line = { width: 100, pieces: [] };
  return {
    fontPx,
    metrics: { ascent: 0, capHeight: 0, descent: 0 },
    issues: [],
    lines: Array.from({ length: lines }, () => line),
  };
}

const nineSixteen = canvasSize('9:16');
const look = captionLookFor(frameLayout(nineSixteen, nineSixteen));

describe('captionBoxFor', () => {
  it('is undefined without captions', () => {
    expect(captionBoxFor([], look)).toBeUndefined();
  });

  it('covers every page, so visuals stay put when the page changes', () => {
    const one = pageOf(1, 88);
    const two = pageOf(2, 88);
    const box = captionBoxFor([one, two], look);
    const tall = captionPaintFor(two, undefined, look).box;
    expect(box).toEqual(tall);
    expect(captionBoxFor([one], look)).toEqual(captionPaintFor(one, undefined, look).box);
  });

  // viz's caption-clearance contract test checks every template against a band of
  // y 63.5–79% and x 9–91% of the frame; render's two-line box must stay inside it.
  it.each(CanvasSchema.options)('sits in the band viz is tested against on %s', (canvas) => {
    const size = canvasSize(canvas);
    const canvasLook = captionLookFor(frameLayout(size, nineSixteen));
    const box = captionBoxFor([pageOf(2, canvasLook.fontPx)], canvasLook);
    expect(box).toBeDefined();
    if (box === undefined) return;
    expect(box.y).toBeGreaterThanOrEqual(size.height * 0.635);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height * 0.79);
    expect(box.x).toBeGreaterThanOrEqual(size.width * 0.09);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width * 0.91);
  });
});
