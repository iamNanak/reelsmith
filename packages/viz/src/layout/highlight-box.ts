import type { DisplayItem } from '../domain/display-list.js';
import { itemBox } from '../domain/item-box.js';

/**
 * Text lines in dark ink, each on a solid accent box (the paper look: one yellow highlight behind
 * the key word). Other items pass through.
 */
export function highlightBoxed(items: readonly DisplayItem[]): DisplayItem[] {
  return items.flatMap((item): DisplayItem[] => {
    if (item.kind !== 'text') return [item];
    const box = itemBox(item, 1.15);
    if (box === undefined) return [item];
    const padX = Math.round(item.font.sizePx * 0.18);
    const padY = Math.round(item.font.sizePx * 0.06);
    const rect: DisplayItem = {
      kind: 'rect',
      ...{ x: box.x - padX, y: box.y - padY, width: box.width + 2 * padX },
      height: box.height + 2 * padY,
      fill: 'accent',
      radius: Math.round(item.font.sizePx * 0.12),
      ...(item.opacity === undefined ? {} : { opacity: item.opacity }),
    };
    return [rect, { ...item, color: 'text' }];
  });
}
