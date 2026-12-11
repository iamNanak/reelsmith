import type { Rect, Size } from './geometry.js';

/**
 * The layouts with more than one picture: the sandwich (a picture above and below the
 * speaker band) and the montage grid (cells whose shots swap every few frames).
 */

/** Share of the frame height the top picture of a sandwich takes. */
const SANDWICH_TOP = 0.33;
/** Where the band ends without a caption to sit on: the bottom picture takes the last third. */
const SANDWICH_BOTTOM = 0.67;
/** The seam follows the caption's middle only inside this range, so neither picture gets thin. */
const SEAM_RANGE = { min: 0.55, max: 0.75 };

export interface SandwichRows {
  /** The first row of the speaker band (the top picture ends here). */
  readonly bandTop: number;
  /** The first row of the bottom picture. */
  readonly bandEnd: number;
}

/** The sandwich rows: the lower seam runs through the caption's middle when it sits low enough. */
export function sandwichRows(frame: Size, captionBox?: Rect): SandwichRows {
  const bandTop = Math.round(frame.height * SANDWICH_TOP);
  const middle = captionBox === undefined ? undefined : captionBox.y + captionBox.height / 2;
  const inRange =
    middle !== undefined &&
    middle >= frame.height * SEAM_RANGE.min &&
    middle <= frame.height * SEAM_RANGE.max;
  const bandEnd = Math.round(inRange ? middle : frame.height * SANDWICH_BOTTOM);
  return { bandTop, bandEnd };
}

/** The two picture boxes of a sandwich: above and below the speaker band. */
export function sandwichCells(frame: Size, rows: SandwichRows): Rect[] {
  return [
    { x: 0, y: 0, width: frame.width, height: rows.bandTop },
    { x: 0, y: rows.bandEnd, width: frame.width, height: frame.height - rows.bandEnd },
  ];
}

/** The black line between grid cells, as a share of the frame width. */
const GUTTER_SHARE = 0.008;

/** Grid cells in reading order: 2×2, or 2 stacked full-width halves. */
export function gridCells(frame: Size, cells: 2 | 4): Rect[] {
  const gap = Math.max(2, Math.round(frame.width * GUTTER_SHARE));
  const half = (length: number) => Math.floor((length - gap) / 2);
  const rows = [
    { y: 0, height: half(frame.height) },
    { y: half(frame.height) + gap, height: frame.height - half(frame.height) - gap },
  ];
  if (cells === 2) return rows.map((row) => ({ x: 0, width: frame.width, ...row }));
  const columns = [
    { x: 0, width: half(frame.width) },
    { x: half(frame.width) + gap, width: frame.width - half(frame.width) - gap },
  ];
  return rows.flatMap((row) => columns.map((column) => ({ ...column, ...row })));
}

/**
 * Which picture cell `cell` shows `elapsedMs` into the window. Every tick all cells swap to the
 * next unseen shots; with exactly as many shots as cells they rotate one place instead, so the
 * frame still changes. No shot shows twice at once while there are at least as many as cells.
 */
export function cellSourceAt(input: {
  readonly cell: number;
  readonly cells: number;
  readonly sources: number;
  readonly elapsedMs: number;
  /** Absent: the cell keeps its own picture (the sandwich). */
  readonly swapMs?: number;
}): number {
  const { cell, cells, sources, swapMs } = input;
  if (swapMs === undefined || sources <= 1) return cell % Math.max(1, sources);
  const tick = Math.max(0, Math.floor(input.elapsedMs / swapMs));
  const step = sources > cells ? cells : 1;
  return (cell + tick * step) % sources;
}
