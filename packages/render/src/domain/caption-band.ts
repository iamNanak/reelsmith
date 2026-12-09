import { canvasSize, type Canvas } from '@reelsmith/schema';
import { maxLinesOf } from './caption-axes.js';
import type { CaptionLayout } from './caption-layout.js';
import {
  captionLookFor,
  captionPaintFor,
  DEFAULT_CAPTION_DESIGN,
  type CaptionDesign,
} from './caption-paint.js';
import { frameLayout } from './frame-layout.js';
import type { Rect, Size } from './geometry.js';

/** What a style says about its captions: its design canvas and its caption design. */
export interface CaptionBandStyle {
  readonly designSize: Size;
  readonly design: CaptionDesign;
}

/**
 * Where captions can appear on a frame before any page is laid out: the paint box of the
 * tallest page (the look's line count at the style's full size), which holds every box
 * `captionBoxFor` gives render's visual pass. Plan checks use it to keep visuals clear.
 */
export function captionBandFor(size: Size, style: CaptionBandStyle): Rect {
  const look = captionLookFor(frameLayout(size, style.designSize), style.design);
  const line = { width: 0, pieces: [] };
  const tallest: CaptionLayout = {
    fontPx: look.fontPx,
    // Its lines have no text, so no plate is drawn and the metrics are never read.
    metrics: { ascent: 0, capHeight: 0, descent: 0 },
    issues: [],
    lines: Array.from({ length: maxLinesOf(look.lines) }, () => line),
  };
  return captionPaintFor(tallest, undefined, look).box;
}

/** The caption band of a style without captions.json, designed at 9:16, on `canvas`. */
export function defaultCaptionBox(canvas: Canvas): Rect {
  return captionBandFor(canvasSize(canvas), {
    designSize: canvasSize('9:16'),
    design: DEFAULT_CAPTION_DESIGN,
  });
}
