/**
 * Pixel measures of one caption-like text band (pure): how much its glyphs change between two
 * frames, and whether its text stops short of the frame's sides. Glyph edges are counted as
 * clone's band finder counts them.
 */
import type { GrayFrame, TextBand } from '@reelsmith/clone';

/** One frame and the text band found in it. */
export interface BandHit {
  readonly frame: GrayFrame;
  readonly band: TextBand;
}

/** Bright-dark glyph edges between horizontal neighbours, as clone's band finder counts them. */
function isEdge(frame: GrayFrame, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x + 1 >= frame.width || y >= frame.height) return false;
  const a = frame.pixels[y * frame.width + x] ?? 0;
  const b = frame.pixels[y * frame.width + x + 1] ?? 0;
  return Math.abs(a - b) >= 70 && Math.max(a, b) >= 170;
}

interface Shift {
  readonly dx: number;
  readonly dy: number;
}

/** Text columns are compared in windows this wide (a glyph or two at 216 px). */
const WINDOW_PX = 8;

interface EdgeCounts {
  edges: number;
  matched: number;
}

/** In one window of columns: glyph edges of `a`, and how many of them `b` has once shifted. */
function windowMatch(
  pair: { a: GrayFrame; b: GrayFrame; shift: Shift },
  rows: { from: number; to: number },
  fromX: number,
): EdgeCounts {
  const { a, b, shift } = pair;
  const counts = { edges: 0, matched: 0 };
  for (let y = rows.from; y <= rows.to; y += 1) {
    for (let x = fromX; x < fromX + WINDOW_PX && x + 1 < a.width; x += 1) {
      if (!isEdge(a, x, y)) continue;
      counts.edges += 1;
      if (isEdge(b, x + shift.dx, y + shift.dy)) counts.matched += 1;
    }
  }
  return counts;
}

/**
 * Share of glyph edges one frame has and the other does not, counted only in windows where both
 * frames show text: a window with no text in one frame is covered there (a head in front of a
 * banner) or empty, which says nothing about whether the text itself changed.
 */
function shiftedChange(
  pair: { a: GrayFrame; b: GrayFrame },
  rows: { from: number; to: number },
  shift: Shift,
): number {
  const total = { edges: 0, matched: 0 };
  const back = { dx: -shift.dx, dy: -shift.dy };
  for (let x = 0; x < pair.a.width; x += WINDOW_PX) {
    const ab = windowMatch({ ...pair, shift }, rows, x);
    const ba = windowMatch({ a: pair.b, b: pair.a, shift: back }, rows, x + shift.dx);
    if (ab.edges === 0 || ba.edges === 0) continue;
    total.edges += ab.edges + ba.edges;
    total.matched += ab.matched + ba.matched;
  }
  return total.edges === 0 ? 0 : 1 - total.matched / total.edges;
}

const SHIFTS: readonly Shift[] = [-2, -1, 0, 1, 2].flatMap((dy) =>
  [-2, -1, 0, 1, 2].map((dx) => ({ dx, dy })),
);

function rowsOf(frame: GrayFrame, bands: readonly TextBand[]): { from: number; to: number } {
  const top = Math.min(...bands.map((b) => b.centerFraction - b.heightFraction / 2));
  const bottom = Math.max(...bands.map((b) => b.centerFraction + b.heightFraction / 2));
  return {
    from: Math.max(0, Math.floor(top * frame.height) - 1),
    to: Math.min(frame.height - 1, Math.ceil(bottom * frame.height) + 1),
  };
}

/** How much of the band's text is new, at the best of small shifts (hand-held text stays the same). */
export function bandChange(a: BandHit, b: BandHit): number {
  const rows = rowsOf(a.frame, [a.band, b.band]);
  return Math.min(...SHIFTS.map((shift) => shiftedChange({ a: a.frame, b: b.frame }, rows, shift)));
}

/** The band's rows, from its top to its bottom. */
function bandRows(hit: BandHit): { from: number; to: number } {
  const { band, frame } = hit;
  return {
    from: Math.max(0, Math.floor((band.centerFraction - band.heightFraction / 2) * frame.height)),
    to: Math.min(
      frame.height - 1,
      Math.ceil((band.centerFraction + band.heightFraction / 2) * frame.height),
    ),
  };
}

function columnHasEdge(frame: GrayFrame, x: number, rows: { from: number; to: number }): boolean {
  for (let y = rows.from; y <= rows.to; y += 1) if (isEdge(frame, x, y)) return true;
  return false;
}

/**
 * Whether the band's text leaves empty columns at the sides adding up to at least `minShare` of
 * the width, as a caption line does; a pattern (a zigzag shirt) runs edge to edge.
 */
export function quietSides(hit: BandHit, minShare: number): boolean {
  const { frame } = hit;
  const rows = bandRows(hit);
  let left = 0;
  while (left < frame.width - 1 && !columnHasEdge(frame, left, rows)) left += 1;
  let right = 0;
  while (right < frame.width - 1 - left && !columnHasEdge(frame, frame.width - 2 - right, rows)) {
    right += 1;
  }
  return left + right >= minShare * frame.width;
}
