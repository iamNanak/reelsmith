import type { Rect } from './geometry.js';

/**
 * The B-roll collage (ADR 0019): 2 to 4 tiles in a grid, appearing one after another, and an
 * outline that steps from tile to tile while `holdMs` runs. Boxes and times only: nothing here
 * knows what a tile shows: a picture and a video clip tile time the same way.
 */

/** One tile: where it rests, and when it starts to appear (ms from the item's start). */
export interface CollageTile {
  readonly box: Rect;
  readonly appearMs: number;
}

export type CollageCount = 2 | 3 | 4;

/** How long one tile takes to fade and grow in. */
export const COLLAGE_MOTION_MS = 300;
/** The most two tiles' appearances are apart. */
const MAX_STAGGER_MS = 400;
/** The tiles' appearances share at most this part of the window. */
const STAGGER_SHARE = 0.4;
/** A tile starts this big and grows to its box. */
const START_SCALE = 0.9;

/** Rows and columns: 2×2 for four, else one column on a tall area and one row on a wide one. */
function gridShape(area: Rect, count: CollageCount): { cols: number; rows: number } {
  if (count === 4) return { cols: 2, rows: 2 };
  return area.width < area.height ? { cols: 1, rows: count } : { cols: count, rows: 1 };
}

/** Equal whole-pixel cells in reading order, `gapPx` between them and round the edge. */
export function collageGrid(area: Rect, count: CollageCount, gapPx: number): Rect[] {
  const { cols, rows } = gridShape(area, count);
  const width = Math.floor((area.width - gapPx * (cols + 1)) / cols);
  const height = Math.floor((area.height - gapPx * (rows + 1)) / rows);
  const left = Math.round(area.x) + gapPx;
  const top = Math.round(area.y) + gapPx;
  return Array.from({ length: count }, (_, k) => ({
    x: left + (k % cols) * (width + gapPx),
    y: top + Math.floor(k / cols) * (height + gapPx),
    width,
    height,
  }));
}

export interface CollageTilesInput {
  readonly area: Rect;
  readonly count: CollageCount;
  readonly windowMs: number;
  readonly gapPx: number;
}

/** When each tile starts to appear (ms from the item's start): k × min(400, 40% of the window / gaps). */
export function collageAppearMs(count: CollageCount, windowMs: number): number[] {
  const stagger = Math.min(MAX_STAGGER_MS, (STAGGER_SHARE * windowMs) / (count - 1));
  return Array.from({ length: count }, (_, k) => Math.round(k * stagger));
}

/** The grid's cells, each with its appear time (collageAppearMs). */
export function collageTiles({ area, count, windowMs, gapPx }: CollageTilesInput): CollageTile[] {
  const appear = collageAppearMs(count, windowMs);
  return collageGrid(area, count, gapPx).map((box, k) => ({ box, appearMs: appear[k] ?? 0 }));
}

/** Fast start, soft landing (cubic ease-out), clamped to 0..1. */
function easeOut(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  return 1 - (1 - p) ** 3;
}

/** A tile's look `sinceStartMs` into the item: opacity 0→1 and scale 0.9→1, never past 1. */
export function collageMotionAt(
  tile: CollageTile,
  sinceStartMs: number,
): { opacity: number; scale: number } {
  const eased = easeOut((sinceStartMs - tile.appearMs) / COLLAGE_MOTION_MS);
  return { opacity: eased, scale: START_SCALE + (1 - START_SCALE) * eased };
}

/**
 * The outlined tile: none without `holdMs`, nor before the last tile is in; then each tile in
 * turn for `holdMs`, round and round.
 */
export function activeTileAt(
  tiles: readonly CollageTile[],
  holdMs: number | undefined,
  sinceStartMs: number,
): number | undefined {
  const last = tiles.at(-1);
  if (holdMs === undefined || holdMs <= 0 || last === undefined) return undefined;
  const since = sinceStartMs - (last.appearMs + COLLAGE_MOTION_MS);
  if (since < 0) return undefined;
  return Math.floor(since / holdMs) % tiles.length;
}
