import type { PillShape } from './caption-axes.js';
import type { Rect } from './geometry.js';

/**
 * Outlines for the hand-made shapes behind a caption key word: a highlighter bar, a strip of
 * tape and a brush stroke. Every edge comes from a fixed formula (no randomness), so the same
 * word draws the same shape on Mac, Windows and Linux. Pure: points in frame pixels.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The highlighter leans like a quick pen stroke: skewX −8°. */
const HIGHLIGHTER_SKEW_DEG = -8;
/** It sits a little low on the word, as a marker swipe does: 15 % in from the top, 5 % from the bottom. */
const HIGHLIGHTER_INSET = { top: 0.15, bottom: 0.05 } as const;
/** Torn tape corners as shares of the strip (the mockup's 2%,8% / 98%,0 / 100%,92% / 0,100%). */
const TAPE_CORNERS: readonly Point[] = [
  { x: 0.02, y: 0.08 },
  { x: 0.98, y: 0 },
  { x: 1, y: 0.92 },
  { x: 0, y: 1 },
];
/** Tape starts at 85 % size and settles to 100 %; it never grows past full size. */
const TAPE_START_SCALE = 0.85;
const TAPE_MAX_TILT_DEG = 3;
/** Brush edges ripple by 8 % of the height; K spaces the ripples along the outline. */
const BRUSH_AMPLITUDE = 0.08;
const BRUSH_K = 1.7;
/** 24 points: 9 along each long edge and 3 round each end cap. */
const BRUSH_EDGE_POINTS = 9;
const BRUSH_CAP_POINTS = 3;

const toRad = (deg: number): number => (deg * Math.PI) / 180;

/** Grow progress as a share 0–1; anything not a number counts as not started. */
function clampProgress(progress: number): number {
  return Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
}

/**
 * The tape's tilt in degrees (negative: the right end rises) so a corner turning about the
 * centre lifts by at most `slackPx`, and never more than 3°.
 */
export function tapeTilt(width: number, slackPx: number): number {
  if (!(width > 0) || !(slackPx > 0)) return 0;
  const ratio = Math.min(1, slackPx / (width / 2));
  return 0 - Math.min(TAPE_MAX_TILT_DEG, (Math.asin(ratio) * 180) / Math.PI);
}

/** The smallest rect around the points; no points is an empty rect at the origin. */
export function outlineBounds(points: readonly Point[]): Rect {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** A skewed bar that sweeps in from the left. The skew turns about the bar's middle line. */
function highlighter(rect: Rect, progress: number): readonly Point[] {
  const top = rect.y + rect.height * HIGHLIGHTER_INSET.top;
  const bottom = rect.y + rect.height * (1 - HIGHLIGHTER_INSET.bottom);
  // skewX(θ) moves a point sideways by tan θ × its distance below the middle line.
  const shift = -Math.tan(toRad(HIGHLIGHTER_SKEW_DEG)) * ((bottom - top) / 2);
  const left = rect.x;
  const right = rect.x + rect.width * progress;
  return [
    { x: left + shift, y: top },
    { x: right + shift, y: top },
    { x: right - shift, y: bottom },
    { x: left - shift, y: bottom },
  ];
}

/** Torn tape: corner shape, then uniform grow-in scale, then tilt, all about the strip's centre. */
function tape(rect: Rect, progress: number, slackPx: number): readonly Point[] {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const scale = TAPE_START_SCALE + (1 - TAPE_START_SCALE) * progress;
  const angle = toRad(tapeTilt(rect.width, slackPx));
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return TAPE_CORNERS.map((corner) => {
    const dx = (rect.x + rect.width * corner.x - cx) * scale;
    const dy = (rect.y + rect.height * corner.y - cy) * scale;
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  });
}

/** A fixed ripple for outline point `i`; `seed` shifts its phase so each word looks different. */
function ripple(height: number, i: number, seed: number): number {
  return BRUSH_AMPLITUDE * height * Math.sin(BRUSH_K * i + seed);
}

/** Three points on an end cap: a half ellipse turning half a turn from angle `from`. */
function cap(centre: Point, radius: Point, from: number): Point[] {
  return Array.from({ length: BRUSH_CAP_POINTS }, (_, j) => {
    const a = from + (Math.PI * (j + 1)) / (BRUSH_CAP_POINTS + 1);
    return { x: centre.x + radius.x * Math.cos(a), y: centre.y + radius.y * Math.sin(a) };
  });
}

/** Where a rippled long edge runs: its height `y`, the rect height `h`, its first point index. */
interface EdgeRow {
  readonly y: number;
  readonly h: number;
  readonly start: number;
}

/** One rippled long edge from `fromX` to `toX`. */
function edge(fromX: number, toX: number, row: EdgeRow & { readonly seed: number }): Point[] {
  return Array.from({ length: BRUSH_EDGE_POINTS }, (_, j) => ({
    x: fromX + ((toX - fromX) * j) / (BRUSH_EDGE_POINTS - 1),
    y: row.y + ripple(row.h, row.start + j, row.seed),
  }));
}

/**
 * A brush stroke that sweeps in from the left: rippled top and bottom edges joined by rounded
 * ends, 24 points clockwise from the top-left.
 */
function brush(rect: Rect, progress: number, seed: number): readonly Point[] {
  const width = rect.width * progress;
  const radius = { x: Math.min(rect.height / 2, width / 2), y: rect.height / 2 };
  const left = rect.x + radius.x;
  const right = rect.x + width - radius.x;
  const cy = rect.y + rect.height / 2;
  const h = rect.height;
  const n = BRUSH_EDGE_POINTS + BRUSH_CAP_POINTS;
  return [
    ...edge(left, right, { y: rect.y, h, start: 0, seed }),
    ...cap({ x: right, y: cy }, radius, -Math.PI / 2),
    ...edge(right, left, { y: rect.y + h, h, start: n, seed }),
    ...cap({ x: left, y: cy }, radius, Math.PI / 2),
  ];
}

/**
 * How far a shape has grown and what fixes its look. `progress` 0–1 is already eased by the
 * caller. `seed` is the word's index (stable, not random) and only changes the brush. `slackPx`
 * is how far a tape corner may rise or drop when the strip tilts; absent or 0 keeps tape level.
 */
export interface ShapeGrow {
  readonly progress: number;
  readonly seed: number;
  readonly slackPx?: number;
}

/**
 * The outline of a key-word shape for a pill `rect`, in frame pixels. Nothing has been drawn yet
 * at progress 0, so the outline is empty.
 */
export function shapeOutline(kind: PillShape, rect: Rect, grow: ShapeGrow): readonly Point[] {
  const p = clampProgress(grow.progress);
  if (p === 0) return [];
  if (kind === 'highlighter') return highlighter(rect, p);
  if (kind === 'tape') return tape(rect, p, grow.slackPx ?? 0);
  return brush(rect, p, grow.seed);
}
