import type { DisplayItem } from './display-list.js';
import type { Box } from './safe-area.js';
import { estimateTextWidth } from './text-fit.js';

/**
 * The box a rect, image or text item covers: text by its estimated width and its size times
 * `lineBox` (1.25 takes in descenders). Undefined for paths, which templates build inside
 * their own box.
 */
export function itemBox(item: DisplayItem, lineBox = 1): Box | undefined {
  if (item.kind === 'rect' || item.kind === 'image') return item;
  if (item.kind === 'path') return undefined;
  const width = estimateTextWidth(item.text, item.font.sizePx);
  const offset = { left: 0, center: width / 2, right: width }[item.align];
  return { x: item.x - offset, y: item.y, width, height: item.font.sizePx * lineBox };
}
