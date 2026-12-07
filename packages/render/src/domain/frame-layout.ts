import { minTextPx, safeBox, type Rect, type Size } from './geometry.js';
import { isObject, numberField } from './lottie-json.js';

/**
 * How one output canvas is laid out. Styles are designed once at their design size (9:16,
 * 1080×1920); on any canvas the design's safe box is scaled to fit inside the canvas safe box
 * and centred there (decision 0007, "Canvases"). On the design canvas itself nothing moves.
 */
export interface FrameLayout {
  /** Output pixels, from `canvasSize()`. */
  readonly size: Size;
  /** Where text may go on this canvas. */
  readonly safeBox: Rect;
  /** Smallest readable text on this canvas. */
  readonly minTextPx: number;
  /** Design pixels → output pixels. */
  readonly designScale: number;
  /** Where the whole design frame lands on this canvas (may reach past its edges). */
  readonly designDest: Rect;
}

export function frameLayout(size: Size, design: Size): FrameLayout {
  const box = safeBox(size);
  const designBox = safeBox(design);
  const designScale = Math.min(box.width / designBox.width, box.height / designBox.height);
  const x = box.x + (box.width - designBox.width * designScale) / 2 - designBox.x * designScale;
  const y = box.y + (box.height - designBox.height * designScale) / 2 - designBox.y * designScale;
  return {
    size,
    safeBox: box,
    minTextPx: minTextPx(size.height),
    designScale,
    designDest: {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(design.width * designScale),
      height: Math.round(design.height * designScale),
    },
  };
}

/** A Lottie template's design size (its `w` × `h`), or `fallback` when it has none. */
export function designSizeOf(template: unknown, fallback: Size): Size {
  const width = isObject(template) ? numberField(template, 'w') : undefined;
  const height = isObject(template) ? numberField(template, 'h') : undefined;
  if (width === undefined || height === undefined || width <= 0 || height <= 0) return fallback;
  return { width, height };
}

/** A design-space length on this canvas, in whole pixels. */
export function scaled(layout: FrameLayout, designPx: number): number {
  return Math.round(designPx * layout.designScale);
}
