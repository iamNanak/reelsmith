import { revealsWords, type Highlight, type Treatment } from './caption-axes.js';
import type { CaptionFontMetrics } from '../ports/text-measurer.port.js';
import type { CaptionUnit } from './caption-units.js';
import { markPad, padRect, plateRows, type LineBox, type Plate } from './caption-plates.js';
import { pillShapeOf, shapedPlates, shapeWaits, type ShapeClock } from './caption-shape-pills.js';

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
  /** Reveal only: how many of `order` are drawn (the rest keep their place, undrawn). */
  readonly shown?: number;
  /** Only on a shaped keyword look: the frame's time, which times each key word's shape. */
  readonly clock?: ShapeClock;
}

/** The page's units once each, in reading order, from its laid-out pieces (by identity). */
export function pageUnits(
  lines: readonly { readonly pieces: readonly { readonly unit: CaptionUnit }[] }[],
): CaptionUnit[] {
  return [...new Set(lines.flatMap((line) => line.pieces.map((piece) => piece.unit)))];
}

/**
 * Reveal: how many of the page's units are drawn at `atMs`, in reading order: every unit that
 * has started (so a gap between words keeps the words already said, and a page's first frame
 * shows its first unit), and never fewer than up to the spoken one. Without a time, up to the
 * spoken one (all of them between words). Undefined for other highlights: all drawn.
 */
export function revealedCount(
  highlight: Highlight,
  marks: PageMarks,
  atMs: number | undefined,
): number | undefined {
  if (!revealsWords(highlight)) return undefined;
  const { order, spoken } = marks;
  const upTo = spoken === undefined ? 0 : order.indexOf(spoken) + 1;
  if (atMs === undefined) return spoken === undefined ? order.length : upTo;
  const unsaid = order.findIndex((unit) => unit.startMs > atMs);
  return Math.max(upTo, unsaid === -1 ? order.length : unsaid);
}

/** False only for a reveal unit not yet said. */
export function isShown(unit: CaptionUnit, marks: PageMarks): boolean {
  return marks.shown === undefined || marks.order.indexOf(unit) < marks.shown;
}

/** Karaoke: said units in `color`, unsaid ones in `upcomingColor`; past the last, all said. */
function karaokeColor(unit: CaptionUnit, marks: PageMarks, look: HighlightLook): string {
  const { highlight, textColor } = look;
  if (highlight.kind !== 'karaoke' || marks.spoken === undefined) return textColor;
  const after = marks.order.indexOf(unit) > marks.order.indexOf(marks.spoken);
  return after ? highlight.upcomingColor : textColor;
}

/** Highlights whose spoken unit is wiped into `highlightColor` from its resting colour. */
export function wipesSpoken(highlight: Highlight): boolean {
  return highlight.kind === 'fill' || highlight.kind === 'marker';
}

/** Fill: a unit before the spoken one on the page (every unit once none is lit). */
function filled(unit: CaptionUnit, marks: PageMarks): boolean {
  if (marks.spoken === undefined) return true;
  return marks.order.indexOf(unit) < marks.order.indexOf(marks.spoken);
}

/** A unit's colour when it is not lit: emphasis words in their colour, the rest in `textColor`. */
function restColor(unit: CaptionUnit, look: HighlightLook): string {
  return unit.emphasis ? (look.emphasisColor ?? look.highlightColor) : look.textColor;
}

/**
 * Keyword: emphasis words in `highlightColor`. A shaped one waits in `emphasisColor ??
 * textColor` (its highlight colour is meant for its shape, so it may not read off it).
 */
function keywordColor(unit: CaptionUnit, marks: PageMarks, look: HighlightLook): string {
  if (!unit.emphasis) return look.textColor;
  return shapeWaits(unit, look.highlight, marks.clock)
    ? (look.emphasisColor ?? look.textColor)
    : look.highlightColor;
}

/**
 * A unit's text colour. Emphasis words use `emphasisColor ?? highlightColor` in every mode,
 * except keyword, which gives them the full highlight look (`highlightColor`) on every frame
 * (a shaped key word only once its shape has started).
 * `pop` and `reveal` mark the spoken unit like `colour` here.
 */
export function unitColor(unit: CaptionUnit, marks: PageMarks, look: HighlightLook): string {
  const { highlight } = look;
  if (highlight.kind === 'keyword') return keywordColor(unit, marks, look);
  const spoken = unit === marks.spoken;
  // The run's wipe paints the highlight over a fill or marker word as it is said.
  if (spoken && wipesSpoken(highlight)) return restColor(unit, look);
  if (spoken && highlight.kind !== 'none') return look.highlightColor;
  if (highlight.kind === 'fill' && filled(unit, marks)) return look.highlightColor;
  if (unit.emphasis) return restColor(unit, look);
  return karaokeColor(unit, marks, look);
}

/** The pill colour and the units that get one; none for highlights without pills. */
function pilled(marks: PageMarks, highlight: Highlight) {
  if (highlight.kind === 'box' || highlight.kind === 'marker') {
    const units = marks.spoken === undefined ? [] : [marks.spoken];
    return { color: highlight.color, units };
  }
  if (highlight.kind === 'keyword' && highlight.style === 'pill') {
    return { color: highlight.color, units: marks.order.filter((unit) => unit.emphasis) };
  }
  return undefined;
}

/** A unit on a whole pill (keyword pill, box): its text sits on it without the look's stroke. */
export function onFullPill(unit: CaptionUnit, marks: PageMarks, highlight: Highlight): boolean {
  // A marker's bar grows under the word; its wipe's bare part drops the stroke instead.
  if (highlight.kind === 'marker') return false;
  if (shapeWaits(unit, highlight, marks.clock)) return false;
  return pilled(marks, highlight)?.units.includes(unit) ?? false;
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
  /** A marker's sweep, 0–1: its pill is that share of its full width, from the left. */
  readonly wipe?: number;
}

/**
 * One pill per piece of every pilled unit: the run's rect grown by the look's mark pad. On a
 * shaped keyword look each pill becomes its word's shape (inside the pad, its slack kept free).
 */
export function pillsFor(input: PillInput, look: HighlightLook): Plate[] {
  const pills = pilled(input.marks, look.highlight);
  if (pills === undefined) return [];
  const pad = markPad(look);
  if (pad === undefined) return [];
  const share = look.highlight.kind === 'marker' ? (input.wipe ?? 1) : 1;
  const slackPx = pad.slackPx ?? 0;
  const placed = input.runs
    .filter((run) => pills.units.includes(run.unit) && isShown(run.unit, input.marks))
    .map((run) => {
      const rows = plateRows(run.line, input.metrics, pad.padY - slackPx);
      const rect = padRect(run, rows, pad.padX);
      const width = Math.round(rect.width * share);
      return { unit: run.unit, plate: { rect: { ...rect, width }, radiusPx: pad.radiusPx } };
    })
    .filter(({ plate }) => plate.rect.width > 0)
    .map(({ unit, plate }) => ({ unit, plate: { ...plate, color: pills.color } }));
  const shaping = pillShapeOf(look.highlight);
  if (shaping === undefined) return placed.map(({ plate }) => plate);
  return shapedPlates(placed, shaping, { clock: input.marks.clock, slackPx });
}
