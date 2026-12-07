import type { Rect } from '../domain/geometry.js';
import type { RgbaFrame } from './frame.port.js';

/** Unpremultiplied RGBA pixels for `box` (box.width × box.height × 4 bytes), placed at box.x/y. */
export interface RgbaRegion {
  readonly box: Rect;
  readonly data: Uint8Array;
}

/**
 * The compositor: one output frame being built from passes. Every method throws on a size
 * mismatch, because a wrong size is a bug, not an expected failure.
 *
 * Adapters may keep an uploaded region and reuse it while the caller passes the same
 * RgbaRegion object again (a caption page that did not change), so callers must not mutate
 * a region's bytes after drawing it.
 */
export interface Surface {
  readonly width: number;
  readonly height: number;
  /** Opaque black. */
  clear(): void;
  /**
   * The footage, fully opaque: the frame's alpha (the mask) is ignored. With a camera `view`
   * (a rect of the frame) only that part is drawn, scaled up to fill the surface.
   */
  drawFrame(frame: RgbaFrame, view?: Rect): void;
  /**
   * The footage blended by its alpha, so only the masked person lands on the surface. Pass the
   * same `view` as drawFrame so the cut-out moves with the footage.
   */
  drawMasked(frame: RgbaFrame, view?: Rect): void;
  /** Blends a transparent layer (a Lottie cue, a caption page) over the surface. */
  drawLayer(layer: RgbaRegion): void;
  /** Copies the finished frame (RGBA, alpha 255) into `target` (width × height × 4 bytes). */
  readInto(target: Uint8Array): void;
}
