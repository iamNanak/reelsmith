import type { FrameView, Rect } from '../domain/geometry.js';
import type { RgbaFrame } from './frame.port.js';

/** Unpremultiplied RGBA pixels for `box` (box.width × box.height × 4 bytes), placed at box.x/y. */
export interface RgbaRegion {
  readonly box: Rect;
  readonly data: Uint8Array;
}

/** Decoded image pixels (a display-list image, a B-roll picture). */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  /** Unpremultiplied RGBA, row by row. */
  readonly data: Uint8Array;
}

/** Rows of the frame copied to the surface at the same width: `height` rows from `srcY`. */
export interface FrameBand {
  readonly srcY: number;
  readonly destY: number;
  readonly height: number;
}

/** How hard a stage backdrop is blurred (px at this surface's size) and darkened (0..1). */
export interface BlurLook {
  readonly blurPx: number;
  readonly darken: number;
}

/** A picture (a B-roll photo or video frame) drawn scaled into a rect of the surface. */
export interface ImageDraw {
  /** Passing the same object again lets the adapter reuse its upload: never mutate its bytes. */
  readonly image: RgbaImage;
  /** The part of the image drawn; the whole image when absent. */
  readonly src?: Rect;
  /** Where it lands, in surface pixels: may be fractional or reach past the edges. */
  readonly dest: Rect;
  /** 0..1, applied to the image and its border. */
  readonly opacity: number;
  /** Whole pixels; nothing is drawn outside it. */
  readonly clip?: Rect;
  /** Rounded corners on `dest`. */
  readonly radiusPx?: number;
  /** A line drawn inside `dest`, following its corners. */
  readonly border?: { readonly color: string; readonly widthPx: number };
  /** Same key on later frames: the adapter re-uploads into one canvas instead of a new one. */
  readonly reuseKey?: string;
}

/**
 * The compositor: one output frame being built from passes. Every method throws on a size
 * mismatch, because a wrong size is a bug, not an expected failure.
 *
 * Adapters may keep an uploaded region and reuse it while the caller passes the same
 * RgbaRegion object again (a caption page that did not change), so callers must not mutate
 * a region's bytes after drawing it.
 *
 * Adapters may also defer drawing until `read()` (the napi adapter composites a frame that
 * changes only a band of rows through a band-sized canvas), so callers must not change a
 * frame's or a region's bytes between drawing it and the next `read()`. Inputs are still
 * checked when drawn: a bad size throws at the call, not at the read.
 */
export interface Surface {
  readonly width: number;
  readonly height: number;
  /** Opaque black. */
  clear(): void;
  /**
   * The footage, fully opaque: the frame's alpha (the mask) is ignored. With a camera `view`
   * (a rect of the frame) only that part is drawn, scaled up to fill the surface; a view with
   * a `clip` lands only inside it, and the frame is drawn unscaled around it.
   */
  drawFrame(frame: RgbaFrame, view?: FrameView): void;
  /**
   * The footage blended by its alpha, so only the masked person lands on the surface. Pass the
   * same `view` as drawFrame so the cut-out moves with the footage.
   */
  drawMasked(frame: RgbaFrame, view?: FrameView): void;
  /**
   * A stage backdrop: the footage, opaque, blurred by `blurPx` and darkened by `darken` (0..1),
   * over every pixel. Optional: without it the backdrop stays black.
   */
  drawBlurredFrame?(frame: RgbaFrame, look: BlurLook): void;
  /**
   * A band of footage rows, fully opaque and unscaled (exact bytes): the speaker's half of a
   * split screen. The rest of the surface is left as it is.
   */
  drawFrameBand(frame: RgbaFrame, band: FrameBand): void;
  /** Blends a transparent layer (a Lottie cue, a caption page) over the surface. */
  drawLayer(layer: RgbaRegion): void;
  /** Blends a picture source-over, resampled with high-quality smoothing. */
  drawImage(draw: ImageDraw): void;
  /**
   * Graphics-only surfaces: a flat colour at `amount` opacity under everything drawn so far,
   * where the footage would be (a cut's flash on the overlay track).
   */
  drawWash?(wash: { colour: readonly [number, number, number]; amount: number }): void;
  /**
   * The caller is done with this picture (a B-roll past its window): the adapter may drop its
   * upload, and any keyed canvas holding it. Drawing it again later still works.
   */
  release?(image: RgbaImage): void;
  /**
   * The finished frame (RGBA, alpha 255; width × height × 4 bytes) in a new buffer each call,
   * which the surface never touches again, so the caller may hand it on and keep it.
   */
  read(): Uint8Array;
}
