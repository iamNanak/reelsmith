import type { CaptionLayout } from './caption-layout.js';
import { captionPaintFor, type CaptionLook } from './caption-paint.js';
import type { Rect } from './geometry.js';

/**
 * Where captions can appear on this canvas: the box around every caption page's paint box,
 * so data visuals can stay clear of all of them and do not move when the page changes.
 * Undefined when the reel has no captions.
 */
export function captionBoxFor(
  layouts: readonly CaptionLayout[],
  look: CaptionLook,
): Rect | undefined {
  const boxes = layouts.map((layout) => captionPaintFor(layout, undefined, look).box);
  if (boxes.length === 0) return undefined;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
