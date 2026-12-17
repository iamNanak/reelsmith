import type { DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';

/** Fixed table: x spot (0..1 across the usable width), start delay after settle, size factor. */
const HEARTS = [
  { dx: 0.5, delayMs: 0, scale: 1.2 },
  { dx: 0.2, delayMs: 180, scale: 0.9 },
  { dx: 0.8, delayMs: 360, scale: 1 },
  { dx: 0.35, delayMs: 560, scale: 1.3 },
  { dx: 0.65, delayMs: 760, scale: 0.8 },
  { dx: 0.1, delayMs: 960, scale: 1.1 },
  { dx: 0.9, delayMs: 1160, scale: 0.9 },
  { dx: 0.45, delayMs: 1360, scale: 1 },
  { dx: 0.7, delayMs: 1560, scale: 1.2 },
] as const;

const RISE_MS = 1400;
const RISE_SHARE = 0.6;
const SWAY_SHARE = 0.04;
/** Control points reach this far from the centre, in heart sizes. */
const EXTENT = 0.55;
export const HEART_FILL = '#ff3b5cff';

function r(value: number): number {
  return Math.round(value * 100) / 100;
}

/** A two-lobe heart of size `s` centred on (cx, cy); every point is within 0.55 s of it. */
function heartPath(cx: number, cy: number, s: number): string {
  const p = (u: number, v: number): string => `${String(r(cx + u * s))},${String(r(cy + v * s))}`;
  return (
    `M${p(0, 0.5)}C${p(-0.55, 0.05)},${p(-0.5, -0.5)},${p(-0.25, -0.5)}` +
    `C${p(-0.1, -0.5)},${p(0, -0.38)},${p(0, -0.3)}` +
    `C${p(0, -0.38)},${p(0.1, -0.5)},${p(0.25, -0.5)}` +
    `C${p(0.5, -0.5)},${p(0.55, 0.05)},${p(0, 0.5)}Z`
  );
}

function heartAt(ctx: FrameContext, box: Box, index: number): DisplayItem | undefined {
  const spec = HEARTS[index];
  if (spec === undefined) return undefined;
  const { localMs, settleMs } = ctx.motion;
  const p = (localMs - settleMs - spec.delayMs) / RISE_MS;
  if (p < 0 || p >= 1) return undefined;
  const size = Math.min(box.width, box.height) * 0.09 * spec.scale;
  const half = EXTENT * size;
  const sway = SWAY_SHARE * box.width;
  const lo = box.x + half + sway;
  const hi = box.x + box.width - half - sway;
  const baseX = hi > lo ? lo + spec.dx * (hi - lo) : box.x + box.width / 2;
  const x = baseX + Math.sin(index * 2 + p * 4) * sway;
  const y = box.y + box.height - half - RISE_SHARE * box.height * p;
  return { kind: 'path', d: heartPath(x, y, size), fill: HEART_FILL, opacity: 1 - p };
}

/** Hearts that float up and fade one after another once the count has landed. */
export function heartPieces(ctx: FrameContext, box: Box): DisplayItem[] {
  return HEARTS.map((_, i) => heartAt(ctx, box, i)).filter(
    (item): item is DisplayItem => item !== undefined,
  );
}
