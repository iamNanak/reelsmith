import { isShown, unitColor, type HighlightLook, type PageMarks } from './caption-highlight.js';
import type { CaptionLayout } from './caption-layout.js';
import type { LineBox } from './caption-plates.js';
import { cappedScale, runPeak, runPop, type PopLimits, type RunPop } from './caption-pop.js';

/**
 * A laid-out caption page as text runs: where each piece sits, its colour and (for pop) its
 * scale, in drawing order. The paint module adds plates, the box and the shadow.
 */

/** One piece of caption text at its top-left corner, in frame pixels. */
export interface TextRun {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  /** '#RRGGBB' or '#RRGGBBAA'. */
  readonly color: string;
  /** Only on a pop look's spoken runs: drawn last, scaled about the pivot. */
  readonly pop?: RunPop;
  /** Only on a reveal look's units not yet said: laid out in place, but not drawn. */
  readonly hidden?: true;
  /**
   * Only on a translation (second line) run: drawn at this size, in the translation's font,
   * instead of the paint's `fontPx`.
   */
  readonly fontPx?: number;
}

export interface PageRows {
  /** The text area's left edge. */
  readonly left: number;
  readonly top: number;
  readonly lineHeightPx: number;
  readonly marks: PageMarks;
  /** The curve's scale on a pop look and what bounds each run; undefined for other looks. */
  readonly pop: { readonly scale: number; readonly limits: PopLimits } | undefined;
}

type Piece = CaptionLayout['lines'][number]['pieces'][number];

/** The piece's scale: the curve's, capped by the gaps to the pieces beside it on its line. */
function pieceScale(pieces: readonly Piece[], at: number, pop: NonNullable<PageRows['pop']>) {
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

/**
 * Every piece as a text run at its top-left corner, in its highlight colour; line by line. On
 * a pop look the spoken unit's runs carry their scale (1 included, so they always draw last);
 * on a reveal look the units not yet said are marked hidden.
 */
export function placeRuns(layout: CaptionLayout, rows: PageRows, look: HighlightLook): TextRun[][] {
  const { left, marks, pop } = rows;
  return layout.lines.map((line, index) =>
    line.pieces.map((piece, at) => {
      const placed = {
        text: piece.text,
        x: Math.round(left + piece.x),
        y: rows.top + index * rows.lineHeightPx,
        color: unitColor(piece.unit, marks, look),
      };
      const run = isShown(piece.unit, marks) ? placed : { ...placed, hidden: true as const };
      if (pop === undefined || piece.unit !== marks.spoken) return run;
      const scale = pieceScale(line.pieces, at, pop);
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
