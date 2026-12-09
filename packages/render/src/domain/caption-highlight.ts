import type { Highlight, Treatment } from './caption-axes.js';
import type { CaptionFontMetrics } from '../ports/text-measurer.port.js';
import type { CaptionUnit } from './caption-units.js';
import { markPad, padRect, plateRows, type LineBox, type Plate } from './caption-plates.js';

/**
 * How a caption page marks words (the highlight axis): each unit's text colour, and the pills
 * drawn behind the spoken unit (`box`) or the emphasis words (`keyword` pill). Pure; the paint
 * module places the runs, this module only decides what they look like.
 */

/** The parts of a caption look the highlight reads. */
export interface HighlightLook {
  readonly textColor: string;
  readonly highlightColor: string;
  readonly emphasisColor?: string;
  readonly fontPx: number;
  readonly treatment: Treatment;
  readonly highlight: Highlight;
}

/** One page as the highlight sees it: the spoken unit and every unit in reading order. */
export interface PageMarks {
  readonly spoken: CaptionUnit | undefined;
  /** Each unit once (a word split across lines is one unit), as `page.lines.flat()` has them. */
  readonly order: readonly CaptionUnit[];
}

/** The page's units once each, in reading order, from its laid-out pieces (by identity). */
export function pageUnits(
  lines: readonly { readonly pieces: readonly { readonly unit: CaptionUnit }[] }[],
): CaptionUnit[] {
  return [...new Set(lines.flatMap((line) => line.pieces.map((piece) => piece.unit)))];
}

/** Karaoke: said units in `color`, unsaid ones in `upcomingColor`; past the last, all said. */
function karaokeColor(unit: CaptionUnit, marks: PageMarks, look: HighlightLook): string {
  const { highlight, textColor } = look;
  if (highlight.kind !== 'karaoke' || marks.spoken === undefined) return textColor;
  const after = marks.order.indexOf(unit) > marks.order.indexOf(marks.spoken);
  return after ? highlight.upcomingColor : textColor;
}

/**
 * A unit's text colour. Emphasis words use `emphasisColor ?? highlightColor` in every mode,
 * except keyword, which gives them the full highlight look (`highlightColor`) on every frame.
 * `pop` and `reveal` mark the spoken unit like `colour` here.
 */
export function unitColor(unit: CaptionUnit, marks: PageMarks, look: HighlightLook): string {
  const { highlight } = look;
  if (highlight.kind === 'keyword') return unit.emphasis ? look.highlightColor : look.textColor;
  const tracked = highlight.kind !== 'none';
  if (tracked && unit === marks.spoken) return look.highlightColor;
  if (unit.emphasis) return look.emphasisColor ?? look.highlightColor;
  return karaokeColor(unit, marks, look);
}

/** The pill colour and the units that get one; none for highlights without pills. */
function pilled(marks: PageMarks, highlight: Highlight) {
  if (highlight.kind === 'box') {
    const units = marks.spoken === undefined ? [] : [marks.spoken];
    return { color: highlight.color, units };
  }
  if (highlight.kind === 'keyword' && highlight.style === 'pill') {
    return { color: highlight.color, units: marks.order.filter((unit) => unit.emphasis) };
  }
  return undefined;
}

/** A laid-out run (one piece of a unit) with the line it sits on. */
interface PlacedRun {
  readonly unit: CaptionUnit;
  readonly x: number;
  readonly width: number;
  readonly line: LineBox;
}

export interface PillInput {
  readonly runs: readonly PlacedRun[];
  readonly marks: PageMarks;
  readonly metrics: CaptionFontMetrics;
}

/** One pill per piece of every pilled unit: the run's rect grown by the look's mark pad. */
export function pillsFor(input: PillInput, look: HighlightLook): Plate[] {
  const pills = pilled(input.marks, look.highlight);
  if (pills === undefined) return [];
  const pad = markPad(look);
  if (pad === undefined) return [];
  return input.runs
    .filter((run) => pills.units.includes(run.unit))
    .map((run) => ({
      rect: padRect(run, plateRows(run.line, input.metrics, pad.padY), pad.padX),
      radiusPx: pad.radiusPx,
      color: pills.color,
    }));
}
