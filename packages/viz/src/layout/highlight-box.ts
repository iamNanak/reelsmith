import type { DisplayItem } from '../domain/display-list.js';
import { itemBox } from '../domain/item-box.js';
import type { Box } from '../domain/safe-area.js';

/** `rect` cut to `bounds`, so a box never reaches past the visual's safe room. */
function clipped(rect: Box, bounds: Box): Box {
  const x = Math.max(rect.x, bounds.x);
  const y = Math.max(rect.y, bounds.y);
  const right = Math.min(rect.x + rect.width, bounds.x + bounds.width);
  const bottom = Math.min(rect.y + rect.height, bounds.y + bounds.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

/**
 * Text lines in dark ink, each on a solid accent box (the paper look: one yellow highlight behind
 * the key word). Other items pass through.
 */
export function highlightBoxed(items: readonly DisplayItem[], bounds: Box): DisplayItem[] {
  return items.flatMap((item): DisplayItem[] => {
    if (item.kind !== 'text') return [item];
    const box = itemBox(item, 1.15);
    if (box === undefined) return [item];
    const padX = Math.round(item.font.sizePx * 0.18);
    const padY = Math.round(item.font.sizePx * 0.06);
    const padded = {
      ...{ x: box.x - padX, y: box.y - padY },
      ...{ width: box.width + 2 * padX, height: box.height + 2 * padY },
    };
    const rect: DisplayItem = {
      kind: 'rect',
      ...clipped(padded, bounds),
      fill: 'accent',
      radius: Math.round(item.font.sizePx * 0.12),
      ...(item.opacity === undefined ? {} : { opacity: item.opacity }),
    };
    return [rect, { ...item, color: 'text' }];
  });
}
