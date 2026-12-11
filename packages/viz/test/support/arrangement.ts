import type { Box } from '../../src/domain/safe-area.js';

/** How the first two boxes sit: one above the other, side by side, or neither. */
export function arrangement(boxes: readonly Box[]): 'column' | 'row' | 'other' {
  const [a, b] = boxes;
  if (a === undefined || b === undefined) return 'other';
  if (a.x === b.x && b.y >= a.y + a.height) return 'column';
  if (a.y === b.y && b.x >= a.x + a.width) return 'row';
  return 'other';
}
