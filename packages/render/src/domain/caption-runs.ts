import type { Gradient } from './caption-axes.js';
import {
  isShown,
  onFullPill,
  unitColor,
  type HighlightLook,
  type PageMarks,
} from './caption-highlight.js';
import type { CaptionLayout } from './caption-layout.js';
import type { LineBox } from './caption-plates.js';
import type { Entrance } from './caption-motion.js';
import { cappedScale, runPeak, runPop, type PopLimits, type RunPop } from './caption-pop.js';

/**
 * A laid-out caption page as text runs: where each piece sits, its colour and (for pop) its
 * scale, in drawing order. The paint module adds plates, the box and the shadow.
 */

/** One piece of caption text at its top-left corner, in frame pixels. */
export interface RunWipe {
  readonly color: string;
  readonly share: number;
  readonly width: number;
  /** A marker's wiped part sits on its bar, so it is drawn without the stroke, like a plate. */
  readonly bare?: true;
}

export interface TextRun {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  /** '#RRGGBB' or '#RRGGBBAA'. */
  readonly color: string;
  /** On a pop look's spoken runs and a grown look's emphasis runs: drawn last, scaled. */
  readonly pop?: RunPop;
  /** Only on a fill or marker look's spoken runs: `color` over the left `share` of `width`. */
  readonly wipe?: RunWipe;
  /** Only on a build look's runs still coming in: their opacity and drop below their place. */
  readonly enter?: Entrance;
  /** Only on a wobble look: a fixed tilt about the run's centre, then a vertical nudge. */
  readonly tilt?: RunTilt;
  /** Only on emphasis runs of a look with `emphasisGradient`: filled left to right. */
  readonly gradient?: Gradient & { readonly width: number };
  /** Only on a reveal look's units not yet said: laid out in place, but not drawn. */
  readonly hidden?: true;
  /** On a whole pill (keyword pill, box): drawn without the look's stroke, like a plate. */
  readonly onPill?: true;
  /**
   * Only on a translation (second line) run: drawn at this size, in the translation's font,
   * instead of the paint's `fontPx`.
   */
  readonly fontPx?: number;
}

export interface RunTilt {
  readonly deg: number;
  readonly dy: number;
  readonly pivotX: number;
  readonly pivotY: number;
}

/** What one grown run is scaled by, and what bounds it. */
interface Growth {
  readonly scale: number;
  readonly limits: PopLimits;
}

export interface PageRows {
  /** The text area's left edge. */
  readonly left: number;
  readonly top: number;
  readonly lineHeightPx: number;
  readonly marks: PageMarks;
  /** The curve's scale on a pop look and what bounds each run; undefined for other looks. */
  readonly pop: Growth | undefined;
  /** The emphasis scale on a look with one, and what bounds each run. */
  readonly emphasis?: Growth;
}

type Piece = CaptionLayout['lines'][number]['pieces'][number];

/** The piece's scale: the curve's, capped by the gaps to the pieces beside it on its line. */
function pieceScale(pieces: readonly Piece[], at: number, pop: Growth) {
  const piece = pieces[at];
  if (piece === undefined) return 1;
  const prev = pieces[at - 1];
  const next = pieces[at + 1];
  const fit = {
    width: piece.width,
    leftGap: prev === undefined ? undefined : piece.x - (prev.x + prev.width),
    rightGap: next === undefined ? undefined : next.x - (piece.x + piece.width),
  };
  const { limits } = pop;
  return cappedScale(pop.scale, runPeak(fit, limits), limits.peak);
}

/** How a piece grows: as the spoken unit of a pop look, or as an emphasis word. */
function growthOf(piece: Piece, rows: PageRows): Growth | undefined {
  if (rows.pop !== undefined && piece.unit === rows.marks.spoken) return rows.pop;
  return piece.unit.emphasis ? rows.emphasis : undefined;
}

/**
 * Every piece as a text run at its top-left corner, in its highlight colour; line by line. On
 * a pop look the spoken unit's runs carry their scale (1 included, so they always draw last),
 * as do emphasis runs on a look with an emphasis scale; on a reveal look the units not yet
 * said are marked hidden.
 */
export function placeRuns(layout: CaptionLayout, rows: PageRows, look: HighlightLook): TextRun[][] {
  const { left, marks } = rows;
  return layout.lines.map((line, index) =>
    line.pieces.map((piece, at) => {
      const placed = {
        text: piece.text,
        x: Math.round(left + piece.x),
        y: rows.top + index * rows.lineHeightPx,
        color: unitColor(piece.unit, marks, look),
      };
      const shown = isShown(piece.unit, marks) ? placed : { ...placed, hidden: true as const };
      const pill = onFullPill(piece.unit, marks, look.highlight);
      const run = pill ? { ...shown, onPill: true as const } : shown;
      const growth = growthOf(piece, rows);
      if (growth === undefined) return run;
      const scale = pieceScale(line.pieces, at, growth);
      return { ...run, pop: runPop({ ...run, width: piece.width }, layout.metrics, scale) };
    }),
  );
}

/** The runs in drawing order: a popped run last, so it covers its neighbours. */
export function drawOrder(runs: readonly (readonly TextRun[])[]): TextRun[] {
  const flat = runs.flat();
  return [...flat.filter((run) => run.pop === undefined), ...flat.filter((run) => run.pop)];
}

/** Each line's box (from its first run), and every piece with the line it sits on. */
export function lineBoxes(layout: CaptionLayout, runs: readonly (readonly TextRun[])[]) {
  const placed = layout.lines.map((line, index) => {
    const row = runs[index] ?? [];
    const [first] = row;
    if (first === undefined) return undefined;
    const box: LineBox = { x: first.x, y: first.y, width: Math.round(line.width) };
    const pieces = line.pieces.map((piece, at) => {
      const x = row[at]?.x ?? first.x;
      return { unit: piece.unit, x, width: Math.round(piece.width), line: box };
    });
    return { box, pieces };
  });
  const lines = placed.filter((line) => line !== undefined);
  return { lines: lines.map((line) => line.box), pieces: lines.flatMap((line) => line.pieces) };
}
