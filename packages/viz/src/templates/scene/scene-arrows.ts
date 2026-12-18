import type { DisplayPath } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { boxCentre, type SceneGrid } from './scene-grid.js';

/**
 * Space left between a piece's box and a connector's end, as a share of the cell's short side.
 * Two glyphs (0.7) on neighbouring cells leave a 0.22 shaft, just over the 0.20 minimum (a head
 * plus both gaps), so neighbouring icons can still be joined.
 */
const GAP_SHARE = 0.04;
const HEAD_SHARE = 0.12;
const HEAD_ANGLE = Math.PI / 6;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A connector between the drawn boxes of two pieces. */
export interface ConnectorDraw {
  readonly kind: 'arrow' | 'line';
  readonly from: Box;
  readonly to: Box;
}

/** The connector's path and the box its strokes cover. */
export interface ConnectorShape {
  readonly path: DisplayPath;
  readonly box: Box;
}

const within = (box: Box, p: Point): boolean =>
  p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height;

const fmt = (value: number): string => String(Number(value.toFixed(2)));
const at = (p: Point): string => `${fmt(p.x)} ${fmt(p.y)}`;

/** How far from a box's centre, along unit direction (ux, uy), the line leaves the box. */
function exitDistance(box: Box, ux: number, uy: number): number {
  const across = Math.abs(ux) > 1e-9 ? box.width / 2 / Math.abs(ux) : Infinity;
  const down = Math.abs(uy) > 1e-9 ? box.height / 2 / Math.abs(uy) : Infinity;
  return Math.min(across, down);
}

/**
 * The two ends, a gap outside each box on the line between their centres. None when the shaft
 * between them would be shorter than an arrowhead plus both gaps: too short to read.
 */
function ends(grid: SceneGrid, c: ConnectorDraw): [Point, Point] | undefined {
  const a = boxCentre(c.from);
  const b = boxCentre(c.to);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length === 0) return undefined;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const gap = GAP_SHARE * grid.unit;
  const pullA = exitDistance(c.from, ux, uy) + gap;
  const pullB = exitDistance(c.to, ux, uy) + gap;
  if (length - pullA - pullB < HEAD_SHARE * grid.unit + 2 * gap) return undefined;
  return [
    { x: a.x + ux * pullA, y: a.y + uy * pullA },
    { x: b.x - ux * pullB, y: b.y - uy * pullB },
  ];
}

/** The two wing tips of an arrowhead at `end`, pointing away from `start`. */
function wings(grid: SceneGrid, start: Point, end: Point): [Point, Point] {
  const back = Math.atan2(start.y - end.y, start.x - end.x);
  const length = HEAD_SHARE * grid.unit;
  const wing = (turn: number): Point => ({
    x: end.x + length * Math.cos(back + turn),
    y: end.y + length * Math.sin(back + turn),
  });
  return [wing(HEAD_ANGLE), wing(-HEAD_ANGLE)];
}

function strokeBox(points: readonly Point[], pad: number): Box {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  return { x, y, width: Math.max(...xs) + pad - x, height: Math.max(...ys) + pad - y };
}

/**
 * A straight arrow or line between two pieces' boxes, ending a gap outside each, as one path so a
 * `trim` draws the shaft first and the head last. Undefined when the boxes leave no room for a
 * readable shaft, or the head would reach into either box.
 */
export function connectorShape(
  ctx: FrameContext,
  grid: SceneGrid,
  c: ConnectorDraw,
): ConnectorShape | undefined {
  const line = ends(grid, c);
  if (line === undefined) return undefined;
  const [start, end] = line;
  const head = c.kind === 'arrow' ? wings(grid, start, end) : undefined;
  const tips = [start, end, ...(head ?? [])];
  if (tips.some((p) => within(c.from, p) || within(c.to, p))) return undefined;
  const shaft = `M${at(start)}L${at(end)}`;
  const d = head === undefined ? shaft : `${shaft}M${at(head[0])}L${at(end)}L${at(head[1])}`;
  const widthPx = Math.max(4, ctx.minTextPx * 0.12);
  return {
    path: { kind: 'path', d, stroke: { color: 'text', widthPx, cap: 'round', join: 'round' } },
    box: strokeBox(tips, widthPx / 2),
  };
}
