import type { Highlight, Treatment } from './caption-axes.js';
import type { CaptionFontMetrics } from '../ports/text-measurer.port.js';
import type { CaptionUnit } from './caption-units.js';
import type { Rect } from './geometry.js';

/**
 * How a caption page marks words (the highlight axis): each unit's text colour, and the pills
 * drawn behind the spoken unit (`box`) or the emphasis words (`keyword` pill). Pure; the paint
 * module places the runs, this module only decides what they look like.
 */

/** An opaque rounded plate or pill behind caption text, in frame pixels. */
export interface Plate {
  readonly rect: Rect;
  readonly radiusPx: number;
  /** '#RRGGBB' or '#RRGGBBAA'. */
  readonly color: string;
}

/** Where a line sits: its top, left edge (its first run) and laid-out width. */
export interface LineBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

/**
 * A plate's top and bottom around one line, from the caption font's metrics (never the line's
 * glyphs): padY above the capitals and padY below the descenders. Pills use the same rows.
 */
export function plateRows(line: LineBox, metrics: CaptionFontMetrics, padY: number) {
  const baseline = line.y + metrics.ascent;
  return {
    top: Math.round(baseline - metrics.capHeight - padY),
    bottom: Math.round(baseline + metrics.descent + padY),
  };
}

/** The parts of a caption look the highlight reads. */
export interface HighlightLook {
  readonly textColor: string;
  readonly highlightColor: string;
  readonly emphasisColor?: string;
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

/**
 * A pill's padding and corner radius: a box treatment's own (so pills match its plates), else
 * the engine default as shares of the drawn font size, which scales with the canvas and with a
 * size tweak. At Mural's 88 px that is padX 11, padY 6, radius 18: the padY and radius of the
 * spec's box plate example. padX stays under half of Anton's word gap (about 0.3 em), so pills
 * on two neighbouring keywords never touch.
 */
function pillSize(fontPx: number, treatment: Treatment) {
  if (treatment.kind === 'box') {
    const { padX, padY, radiusPx } = treatment;
    return { padX, padY, radiusPx };
  }
  return {
    padX: Math.round(fontPx * 0.12),
    padY: Math.round(fontPx * 0.07),
    radiusPx: Math.round(fontPx * 0.2),
  };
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
  readonly fontPx: number;
  readonly metrics: CaptionFontMetrics;
}

/** One pill per piece of every pilled unit: the run's rect grown by padX and padY. */
export function pillsFor(input: PillInput, look: HighlightLook): Plate[] {
  const pills = pilled(input.marks, look.highlight);
  if (pills === undefined) return [];
  const { padX, padY, radiusPx } = pillSize(input.fontPx, look.treatment);
  return input.runs
    .filter((run) => pills.units.includes(run.unit))
    .map((run) => {
      const rows = plateRows(run.line, input.metrics, padY);
      const rect = {
        x: run.x - padX,
        y: rows.top,
        width: run.width + 2 * padX,
        height: rows.bottom - rows.top,
      };
      return { rect, radiusPx, color: pills.color };
    });
}
