import type { RgbaImage, RgbaRegion } from './surface.port.js';
import type { DisplayFont, DisplayList, Theme } from './visual-frames.port.js';

/** Decoded pixels now live beside the compositor (which draws them); kept here for importers. */
export type { RgbaImage } from './surface.port.js';

/** Resolves `DisplayImage.ref`; undefined when the image is unknown. */
export interface ImageSource {
  image(ref: string): RgbaImage | undefined;
}

export interface DisplayListPaint {
  readonly list: DisplayList;
  readonly theme: Theme;
  readonly images: ImageSource;
}

export interface PaintedList {
  /** Undefined when the list drew nothing on the canvas. */
  readonly region: RgbaRegion | undefined;
  /** Image refs the ImageSource did not know; those items were skipped. */
  readonly missingImages: readonly string[];
}

/**
 * Paints a display list (rects, SVG paths with trim, text runs, images) onto a transparent
 * layer with bundled fonts only, and returns just its bounding region for the Surface to blend.
 */
export interface DisplayListPainter {
  paintDisplayList(paint: DisplayListPaint): PaintedList;
}

/**
 * The width a display-list text item of `text` in `font` is drawn at, px: the same shaping and
 * font fallbacks as paintDisplayList, so a glyph the font lacks counts at its fallback's width.
 */
export interface DisplayTextMeasurer {
  measureDisplayText(text: string, font: DisplayFont): number;
}

/** Paints display lists and measures their text the same way. */
export type DisplayPainter = DisplayListPainter & DisplayTextMeasurer;
