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
 * True for a picture or plain ground that fills the bleed box, or a picture spanning its full
 * width inside it (a wide clip on white): exempt from the safe-area check.
 */
export function isBleedPicture(item: DisplayItem, layout: VizLayout, size: CanvasSize): boolean {
  if (item.kind !== 'image' && item.kind !== 'rect') return false;
  const box = bleedBox(layout, size);
  const across = item.x === box.x && item.width === box.width;
  const fills = across && item.y === box.y && item.height === box.height;
  const inside = item.y >= box.y && item.y + item.height <= box.y + box.height;
  return fills || (item.kind === 'image' && across && inside);
}
