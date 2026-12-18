import type { DisplayPath } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { boxCentre, cellBox, GLYPH_SHARE, type SceneGrid } from './scene-pieces.js';
import type { SceneCell } from './slots.schema.js';

/** Space left between a glyph's edge and a connector's end, as a share of the cell's short side. */
const GAP_SHARE = 0.05;
const HEAD_SHARE = 0.12;
const HEAD_ANGLE = Math.PI / 6;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A connector between two pieces' cells. */
export interface ConnectorDraw {
  readonly kind: 'arrow' | 'line';
  readonly from: SceneCell;
  readonly to: SceneCell;
}

const fmt = (value: number): string => String(Number(value.toFixed(2)));
const at = (p: Point): string => `${fmt(p.x)} ${fmt(p.y)}`;

/**
 * How far from a cell centre, along unit direction (ux, uy), the line leaves the glyph square
 * and its gap: 0.4 of the short side straight across, further on a diagonal.
 */
function clearance(grid: SceneGrid, ux: number, uy: number): number {
  const half = (GLYPH_SHARE / 2) * grid.unit;
  return half / Math.max(Math.abs(ux), Math.abs(uy)) + GAP_SHARE * grid.unit;
}

/** The connector's two ends, each pulled in from its cell centre to clear the glyph. */
function ends(grid: SceneGrid, c: ConnectorDraw): [Point, Point] {
  const a = boxCentre(cellBox(grid, c.from));
  const b = boxCentre(cellBox(grid, c.to));
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length === 0) return [a, b];
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const pull = clearance(grid, ux, uy);
  return [
    { x: a.x + ux * pull, y: a.y + uy * pull },
    { x: b.x - ux * pull, y: b.y - uy * pull },
  ];
}

/** The two strokes of an arrowhead at `end`, pointing away from `start`. */
function head(grid: SceneGrid, start: Point, end: Point): string {
  const back = Math.atan2(start.y - end.y, start.x - end.x);
  const length = HEAD_SHARE * grid.unit;
  const wing = (turn: number): Point => ({
    x: end.x + length * Math.cos(back + turn),
    y: end.y + length * Math.sin(back + turn),
  });
  return `M${at(wing(HEAD_ANGLE))}L${at(end)}L${at(wing(-HEAD_ANGLE))}`;
}

/**
 * A straight arrow or line from one piece's cell towards another's, one path so a `trim`
 * draws the shaft first and the head last.
 */
export function connectorPath(ctx: FrameContext, grid: SceneGrid, c: ConnectorDraw): DisplayPath {
  const [start, end] = ends(grid, c);
  const shaft = `M${at(start)}L${at(end)}`;
  return {
    kind: 'path',
    d: c.kind === 'arrow' ? `${shaft}${head(grid, start, end)}` : shaft,
    stroke: {
      color: 'text',
      widthPx: Math.max(4, ctx.minTextPx * 0.12),
      cap: 'round',
      join: 'round',
    },
  };
}

/** The box spanning both cells: what a connector's entrance moves about. */
export function connectorBox(grid: SceneGrid, c: ConnectorDraw): Box {
  const a = cellBox(grid, c.from);
  const b = cellBox(grid, c.to);
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}
