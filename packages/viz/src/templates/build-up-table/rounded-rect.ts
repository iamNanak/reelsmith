import type { Box } from '../../domain/safe-area.js';

function n(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** A closed rounded rectangle as SVG path data, for stroking an outline round a box. */
export function roundedRectPath(box: Box, radius: number): string {
  const r = Math.max(0, Math.min(radius, box.width / 2, box.height / 2));
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const arc = (x: number, y: number): string => `A${n(r)},${n(r)},0,0,1,${n(x)},${n(y)}`;
  return [
    `M${n(box.x + r)},${n(box.y)}`,
    `H${n(right - r)}`,
    arc(right, box.y + r),
    `V${n(bottom - r)}`,
    arc(right - r, bottom),
    `H${n(box.x + r)}`,
    arc(box.x, bottom - r),
    `V${n(box.y + r)}`,
    arc(box.x + r, box.y),
    'Z',
  ].join('');
}
