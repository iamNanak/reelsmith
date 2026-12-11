import { SPLIT_SEAM_PX, splitRow, type CanvasSize } from '@reelsmith/schema';
import type { DisplayItem } from './display-list.js';
import type { Box, VizLayout } from './safe-area.js';

/**
 * Where a full-bleed picture goes: the whole frame, or a split's whole top half down to the
 * seam. Pictures fill to the edges on purpose; the safe area is for text.
 */
export function bleedBox(layout: VizLayout, size: CanvasSize): Box {
  const row = layout === 'split' ? splitRow(size) : undefined;
  if (row === undefined) return { x: 0, y: 0, width: size.width, height: size.height };
  return { x: 0, y: 0, width: size.width, height: row - SPLIT_SEAM_PX / 2 };
}

/**
 * True for a picture that fills the bleed box, or spans its full width inside it (a wide
 * picture), and for the plain backdrop that fills it: exempt from the safe-area check.
 */
export function isBleedPicture(item: DisplayItem, layout: VizLayout, size: CanvasSize): boolean {
  if (item.kind !== 'image' && item.kind !== 'rect') return false;
  const box = bleedBox(layout, size);
  const wide = item.x === box.x && item.width === box.width;
  const inside = item.y >= box.y && item.y + item.height <= box.y + box.height;
  const whole = item.y === box.y && item.height === box.height;
  return wide && (item.kind === 'image' ? inside : whole);
}
