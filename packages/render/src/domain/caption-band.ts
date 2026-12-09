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
 * Caption font metrics no caption font exceeds, for the band (which has no font to measure):
 * ascent + descent 1.8 em, against at most 1.76 em (Pacifico's hhea; Anton 1.51, Noto Sans
 * 1.36) for every font in the repo, and the engine's descent (glyph bounds) is below hhea's.
 * Cap height equals ascent, so a plate's top is never lower than the line's top − padY.
 */
const BOUND_EM = { ascent: 1.5, descent: 0.3 };

/** The tallest caption font line (hhea ascender + |descender|, in em) the band holds. */
export const CAPTION_FONT_EXTENT_EM = BOUND_EM.ascent + BOUND_EM.descent;

function boundMetrics(fontPx: number) {
  const ascent = BOUND_EM.ascent * fontPx;
  return { ascent, capHeight: ascent, descent: BOUND_EM.descent * fontPx };
}

/**
 * Where captions can appear on a frame before any page is laid out: the paint box of the
 * tallest page (the look's line count at the style's full size, with room for the largest plate
 * or pill any caption font draws), which holds every box `captionBoxFor` gives render's visual
 * pass. Plan checks use it to keep visuals clear.
 */
export function captionBandFor(size: Size, style: CaptionBandStyle): Rect {
  const look = captionLookFor(frameLayout(size, style.designSize), style.design);
  const line = { width: 0, pieces: [] };
  const tallest: CaptionLayout = {
    fontPx: look.fontPx,
    metrics: boundMetrics(look.fontPx),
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
