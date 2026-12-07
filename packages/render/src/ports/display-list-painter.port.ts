import type { RgbaRegion } from './surface.port.js';
import type { DisplayList, Theme } from './visual-frames.port.js';

/** Decoded image pixels for a display-list image reference. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  /** Unpremultiplied RGBA, row by row. */
  readonly data: Uint8Array;
}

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
