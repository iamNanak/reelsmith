import type { DisplayItem, ItemTransform } from './display-list.js';
import type { Box } from './safe-area.js';
import { estimateTextWidth } from './text-fit.js';

/** Where `box` is drawn under `t`: scaled about the origin, then moved by dx/dy. */
export function transformBox(box: Box, t: ItemTransform | undefined): Box {
  if (!t) return box;
  const scale = Math.max(0, t.scale);
  return {
    x: t.originX + (box.x - t.originX) * scale + (t.dx ?? 0),
    y: t.originY + (box.y - t.originY) * scale + (t.dy ?? 0),
    width: box.width * scale,
    height: box.height * scale,
  };
}

/**
 * The box a rect, image or text item covers: text by its estimated width and its size times
 * `lineBox` (1.25 takes in descenders). Undefined for paths, which templates build inside
 * their own box. A `transform` moves and scales the box to where the item is drawn.
 */
export function itemBox(item: DisplayItem, lineBox = 1): Box | undefined {
  if (item.kind === 'path') return undefined;
  return transformBox(untransformedBox(item, lineBox), item.transform);
}

function untransformedBox(item: Exclude<DisplayItem, { kind: 'path' }>, lineBox: number): Box {
  if (item.kind === 'rect' || item.kind === 'image') {
    return { x: item.x, y: item.y, width: item.width, height: item.height };
  }
  const width = estimateTextWidth(item.text, item.font.sizePx);
  const offset = { left: 0, center: width / 2, right: width }[item.align];
  return { x: item.x - offset, y: item.y, width, height: item.font.sizePx * lineBox };
}
