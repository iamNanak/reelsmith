import { canvasSize, CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { captionBandFor, defaultCaptionBox } from './caption-band.js';
import { captionBoxFor } from './caption-box.js';
import type { CaptionLayout } from './caption-layout.js';
import { captionLookFor, DEFAULT_CAPTION_DESIGN } from './caption-paint.js';
import { MAX_LINES } from './caption-pages.js';
import { frameLayout } from './frame-layout.js';
import type { Rect } from './geometry.js';

const nineSixteen = canvasSize('9:16');
const defaults = { designSize: nineSixteen, design: DEFAULT_CAPTION_DESIGN };

function pageOf(lines: number, fontPx: number): CaptionLayout {
  const line = { width: 100, pieces: [] };
  return { fontPx, issues: [], lines: Array.from({ length: lines }, () => line) };
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

describe('captionBandFor', () => {
  it.each(CanvasSchema.options)('is the box render gives visuals for a full page on %s', (c) => {
    const size = canvasSize(c);
    const look = captionLookFor(frameLayout(size, nineSixteen));
    const full = captionBoxFor([pageOf(MAX_LINES, look.fontPx)], look);
    expect(captionBandFor(size, defaults)).toEqual(full);
  });

  it('holds every shorter or shrunk page', () => {
    const look = captionLookFor(frameLayout(nineSixteen, nineSixteen));
    const band = captionBandFor(nineSixteen, defaults);
    for (const page of [pageOf(1, look.fontPx), pageOf(MAX_LINES, look.minFontPx)]) {
      const box = captionBoxFor([page], look);
      expect(box !== undefined && contains(band, box)).toBe(true);
    }
  });

  it("follows the style's caption design", () => {
    const low = { ...DEFAULT_CAPTION_DESIGN, bottomInsetPx: 0 };
    const band = captionBandFor(nineSixteen, { designSize: nineSixteen, design: low });
    expect(band.y).toBeGreaterThan(captionBandFor(nineSixteen, defaults).y);
  });
});

describe('defaultCaptionBox', () => {
  it.each(CanvasSchema.options)('is the default design on %s', (canvas) => {
    expect(defaultCaptionBox(canvas)).toEqual(captionBandFor(canvasSize(canvas), defaults));
  });
});
