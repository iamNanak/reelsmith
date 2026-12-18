import { collageTiles, type CollageCount, type CollageTile } from '../domain/collage-layout.js';
import type { BrollStyle } from '../domain/broll-style.js';
import { scaled, type FrameLayout } from '../domain/frame-layout.js';
import type { Rect } from '../domain/geometry.js';

/** A collage's tiles: the art keys (brollSources) in reading order, their cells, the outline hold. */
export interface CollageTiles {
  readonly sources: readonly string[];
  readonly cells: readonly CollageTile[];
  readonly holdMs?: number;
}

/** The pictures of one collage item and its window. */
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

/** The space between and around the tiles, as a share of the frame width. */
const GAP_SHARE = 0.02;
const MAX_TILES = 4;

/**
 * A collage (ADR 0019): 2 to 4 tiles in a grid on black, rounded and outlined in the card look.
 * Fewer than two pictures (a plan error) draw the one picture alone on black.
 */
export function collagePlacement(look: CollageLook, run: CollageRun) {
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
