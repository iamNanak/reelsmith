import type { DisplayItem } from '../../src/index.js';
import type { Box } from '../../src/domain/safe-area.js';
import { estimateTextWidth } from '../../src/domain/text-fit.js';

/**
 * Test-only bounds of display items, on the generous side: text gets a line box of 1.25× its
 * size (descenders), strokes their half width, and an arc the whole circle it lies on.
 */

interface Point {
  readonly x: number;
  readonly y: number;
}

const LINE_BOX = 1.25;

function boundsOf(points: readonly Point[], pad: number): Box | undefined {
  if (points.length === 0) return undefined;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  return { x, y, width: Math.max(...xs) + pad - x, height: Math.max(...ys) + pad - y };
}

/** The circle an SVG arc (rx = ry, no rotation) lies on, as its four extreme points. */
function arcCircle(from: Point, args: readonly number[]): Point[] {
  const [radius = 0, , , large = 0, sweep = 0, x = 0, y = 0] = args;
  const hx = (from.x - x) / 2;
  const hy = (from.y - y) / 2;
  const half = Math.hypot(hx, hy);
  const r = Math.max(radius, half);
  const sign = large === sweep ? -1 : 1;
  const k = half === 0 ? 0 : (sign * Math.sqrt(Math.max(0, r * r - half * half))) / half;
  const cx = k * hy + (from.x + x) / 2;
  const cy = -k * hx + (from.y + y) / 2;
  return [
    { x: cx - r, y: cy - r },
    { x: cx + r, y: cy + r },
  ];
}

const ORIGIN: Point = { x: 0, y: 0 };
const STEP: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, A: 7 };

/** The points one segment adds, ending at its end point. */
function segmentPoints(command: string, from: Point, chunk: readonly number[]): Point[] {
  if (command === 'H') return [{ x: chunk[0] ?? 0, y: from.y }];
  if (command === 'V') return [{ x: from.x, y: chunk[0] ?? 0 }];
  const end = { x: chunk.at(-2) ?? 0, y: chunk.at(-1) ?? 0 };
  if (command === 'A') return [...arcCircle(from, chunk), end];
  if (command === 'C') {
    const controls = [0, 2].map((i) => ({ x: chunk[i] ?? 0, y: chunk[i + 1] ?? 0 }));
    return [...controls, end];
  }
  return [end];
}

/**
 * Points that bound an absolute M/L/H/V/C/A/Z path (a cubic lies inside its control points);
 * throws on any other command.
 */
function pathPoints(d: string): Point[] {
  const points: Point[] = [ORIGIN];
  for (const [, command = '', rest = ''] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/gu)) {
    if (command === 'Z') continue;
    const step = STEP[command];
    if (step === undefined) throw new Error(`path command ${command} not handled by the bounds`);
    const args = rest
      .split(/[\s,]+/u)
      .filter(Boolean)
      .map(Number);
    for (let i = 0; i + step <= args.length; i += step) {
      points.push(...segmentPoints(command, points.at(-1) ?? ORIGIN, args.slice(i, i + step)));
    }
  }
  return points.slice(1);
}

/** A box around everything an item can paint, or undefined for an empty path. */
export function itemBounds(item: DisplayItem): Box | undefined {
  switch (item.kind) {
    case 'rect':
    case 'image':
      return { x: item.x, y: item.y, width: item.width, height: item.height };
    case 'text': {
      const width = estimateTextWidth(item.text, item.font.sizePx);
      const offset = { left: 0, center: width / 2, right: width }[item.align];
      return { x: item.x - offset, y: item.y, width, height: item.font.sizePx * LINE_BOX };
    }
    case 'path':
      return boundsOf(pathPoints(item.d), (item.stroke?.widthPx ?? 0) / 2);
  }
}
