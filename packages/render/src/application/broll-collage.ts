import type { BrollItem, TimeRange } from '@reelsmith/schema';
import { collageTiles, type CollageCount, type CollageTile } from '../domain/collage-layout.js';
import type { BrollStyle } from '../domain/broll-style.js';
import { scaled, type FrameLayout } from '../domain/frame-layout.js';
import type { Rect } from '../domain/geometry.js';
import type { WantedArt } from './broll-art.js';

/** A collage's tiles: the art keys (brollSources) in reading order, their cells, the outline hold. */
export interface CollageTiles {
  readonly sources: readonly string[];
  readonly cells: readonly CollageTile[];
  readonly holdMs?: number;
}

/** The pictures and clips of one collage item and its window. */
export interface CollageRun {
  readonly sources: readonly string[];
  readonly windowMs: number;
  readonly holdMs?: number | undefined;
}

export interface CollageLook {
  readonly layout: FrameLayout;
  readonly style: BrollStyle;
  /** The whole frame: the black backdrop covers it. */
  readonly frame: Rect;
  /** Where the grid sits: the frame above low captions. */
  readonly area: Rect;
}

/**
 * A collage's placement: the part of broll-place.ts BrollPlacement it sets (kept here, not
 * imported, because broll-place imports this file).
 */
export interface CollagePlacement {
  readonly box: Rect;
  readonly mode: 'cover';
  readonly backdrop: 'black';
  readonly radiusPx?: number;
  readonly border?: { readonly color: string; readonly widthPx: number };
  readonly tiles?: CollageTiles;
}

/** The space between and around the tiles, as a share of the frame width. */
const GAP_SHARE = 0.02;
const MAX_TILES = 4;

/**
 * A collage (ADR 0019): 2 to 4 tiles in a grid on black, rounded and outlined in the card look.
 * Fewer than two tiles (a plan error) draw the one picture or clip alone on black.
 */
export function collagePlacement(look: CollageLook, run: CollageRun): CollagePlacement {
  const { layout, style, frame, area } = look;
  const base = { box: frame, mode: 'cover' as const, backdrop: 'black' as const };
  const sources = run.sources.slice(0, MAX_TILES);
  if (sources.length < 2) return base;
  const gapPx = Math.round(GAP_SHARE * layout.size.width);
  const count = sources.length as CollageCount;
  const tiles: CollageTiles = {
    sources,
    cells: collageTiles({ area, count, windowMs: run.windowMs, gapPx }),
    ...(run.holdMs === undefined ? {} : { holdMs: run.holdMs }),
  };
  const { card } = style;
  return {
    ...base,
    radiusPx: scaled(layout, card.radiusPx),
    border: { color: card.frame.color, widthPx: scaled(layout, card.frame.widthPx) },
    tiles,
  };
}

/**
 * What each tile decodes, cover at its own cell size. A clip tile reads from the item's
 * trimStartMs (cropped around its focus) the moment it appears: its range starts at the item
 * start + the tile's appear time and ends with the item's draw range, so it holds its last
 * frame if it ends sooner. A picture tile ignores the trim.
 */
export function collageArt(
  item: Pick<BrollItem, 'trimStartMs' | 'focus'>,
  tiles: CollageTiles,
  range: TimeRange,
): WantedArt[] {
  const { trimStartMs, focus } = item;
  const extra = {
    ...(trimStartMs === undefined ? {} : { trimStartMs }),
    ...(focus === undefined ? {} : { focus }),
  };
  return tiles.sources.flatMap((id, k) => {
    const cell = tiles.cells[k];
    if (cell === undefined) return [];
    const box = { width: cell.box.width, height: cell.box.height };
    const startMs = range.startMs + cell.appearMs;
    return [{ id, box, mode: 'cover' as const, range: { startMs, endMs: range.endMs }, ...extra }];
  });
}
