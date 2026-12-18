import { linePitchPx } from './caption-line-pitch.js';
import type { FrameRate } from '@reelsmith/schema';
import {
  DEFAULT_LINE_RULE,
  type Gradient,
  type Highlight,
  type LineRule,
  type TranslationDesign,
  type Treatment,
  type Wobble,
} from './caption-axes.js';
import {
  isShown,
  pageUnits,
  pillsFor,
  revealedCount,
  type PageMarks,
} from './caption-highlight.js';
import { spokenWipe } from './caption-motion.js';
import { markInset, platesFor, type LineBox, type Plate } from './caption-plates.js';
import { shapeMarks } from './caption-shape-pills.js';
import type { CaptionLayout } from './caption-layout.js';
import { paintBox } from './caption-paint-box.js';
import { lookPeak, popMargin, popStrokePx, type PopLimits } from './caption-pop.js';
import { decorateRuns, inkMargin } from './caption-run-looks.js';
import { drawOrder, lineBoxes, placeRuns, type TextRun } from './caption-runs.js';
import {
  translationLookFor,
  translationReservePx,
  translationRuns,
  translationTextArea,
  withTranslationPlates,
  type PlacedTranslation,
  type TranslationLook,
} from './caption-translation-paint.js';
import type { CaptionUnit } from './caption-units.js';
import { scaled, type FrameLayout } from './frame-layout.js';
import type { CaptionFontMetrics } from '../ports/text-measurer.port.js';
import type { Rect, Size } from './geometry.js';

/**
 * Turns a laid-out caption page into exact text positions and colours, so the painter only
 * draws. Lines are stacked upwards from `bottomY`, inside the platform safe zone; with a
 * translation, its block takes the bottom and the main lines stack up from above it.
 */
export interface CaptionLook {
  readonly fontPx: number;
  readonly minFontPx: number;
  /** Line height as a share of the font size. */
  readonly lineHeight: number;
  /** Bottom edge of the last line, in frame pixels. */
  readonly bottomY: number;
  readonly safeBox: Rect;
  /** The whole frame; the paint box never leaves it. */
  readonly frame: Size;
  /** Extra room around the text for the shadow (and a strong shadow's or a plate's pad). */
  readonly padPx: number;
  /** '#RRGGBB' or '#RRGGBBAA', like every colour below. */
  readonly textColor: string;
  readonly highlightColor: string;
  /** Plan-emphasised words that are not the spoken one; highlightColor when absent. */
  readonly emphasisColor?: string;
  /** A style font (file name without extension) tried before the bundled fallbacks. */
  readonly fontFamily?: string;
  /** An outline drawn under the fill; absent means none (a width of 0 is never stored). */
  readonly stroke?: CaptionStroke;
  /** Upper-case the text before layout, so measuring and splitting see the final text. */
  readonly uppercase: boolean;
  readonly lines: LineRule;
  readonly treatment: Treatment;
  readonly highlight: Highlight;
  /** The second line's look; only when the reel draws a translation and the style has one. */
  readonly translation?: TranslationLook;
  readonly wobble?: Wobble;
  readonly emphasisGradient?: Gradient;
  /** Emphasis words are drawn this much bigger (never with a pop highlight). */
  readonly emphasisScale?: number;
}

export interface CaptionStroke {
  readonly color: string;
  readonly widthPx: number;
}

/** A caption look in design pixels (the style's design canvas); scaled per canvas. */
export interface CaptionDesign {
  readonly fontPx: number;
  readonly lineHeight: number;
  /** From the bottom of the safe box up to the bottom edge of the last line. */
  readonly bottomInsetPx: number;
  readonly padPx: number;
  readonly textColor: string;
  readonly highlightColor: string;
  readonly emphasisColor?: string;
  readonly fontFamily?: string;
  readonly stroke?: CaptionStroke;
  readonly uppercase: boolean;
  readonly lines: LineRule;
  readonly treatment: Treatment;
  readonly highlight: Highlight;
  /** The second line's look; absent when the style or preset has no `translation` block. */
  readonly translation?: TranslationDesign;
  readonly wobble?: Wobble;
  readonly emphasisGradient?: Gradient;
  readonly emphasisScale?: number;
}

/** The look for a style without captions.json (white, yellow highlight, no stroke). */
export const DEFAULT_CAPTION_DESIGN: CaptionDesign = {
  fontPx: 88,
  lineHeight: 1.3,
  bottomInsetPx: 56,
  padPx: 24,
  textColor: '#FFFFFF',
  highlightColor: '#FFD600',
  uppercase: false,
  lines: DEFAULT_LINE_RULE,
  treatment: { kind: 'soft' },
  highlight: { kind: 'colour' },
};

/** The per-word extras of a design, carried over as they are (the wobble's nudge scales). */
function wordExtras(layout: FrameLayout, design: CaptionDesign) {
  const { wobble, emphasisGradient, emphasisScale } = design;
  return {
    ...(wobble === undefined ? {} : { wobble: { ...wobble, px: scaled(layout, wobble.px) } }),
    ...(emphasisGradient === undefined ? {} : { emphasisGradient }),
    ...(emphasisScale === undefined ? {} : { emphasisScale }),
  };
}

/** The optional parts of a design, carried over as they are (the stroke width scales). */
function extras(layout: FrameLayout, design: CaptionDesign) {
  const { emphasisColor, fontFamily, stroke, translation } = design;
  return {
    ...wordExtras(layout, design),
    ...(emphasisColor === undefined ? {} : { emphasisColor }),
    ...(translation === undefined ? {} : { translation: translationLookFor(layout, translation) }),
    ...(fontFamily === undefined ? {} : { fontFamily }),
    ...(stroke === undefined
      ? {}
      : { stroke: { color: stroke.color, widthPx: Math.max(1, scaled(layout, stroke.widthPx)) } }),
  };
}

/** A box's and a glow's sizes scale with the canvas; every other treatment is copied. */
function scaledTreatment(layout: FrameLayout, treatment: Treatment): Treatment {
  if (treatment.kind === 'glow') return { ...treatment, blurPx: scaled(layout, treatment.blurPx) };
  if (treatment.kind !== 'box') return treatment;
  return {
    ...treatment,
    radiusPx: scaled(layout, treatment.radiusPx),
    padX: scaled(layout, treatment.padX),
    padY: scaled(layout, treatment.padY),
  };
}

/** A build's rise and blur scale with the canvas; every other highlight is copied. */
function scaledHighlight(layout: FrameLayout, highlight: Highlight): Highlight {
  if (highlight.kind !== 'build') return highlight;
  const risePx = scaled(layout, highlight.risePx);
  const { blurPx } = highlight;
  return blurPx === undefined
    ? { ...highlight, risePx }
    : { ...highlight, risePx, blurPx: scaled(layout, blurPx) };
}

/** The caption look on one canvas: sizes scale with it, text never below its minimum. */
export function captionLookFor(
  layout: FrameLayout,
  design: CaptionDesign = DEFAULT_CAPTION_DESIGN,
): CaptionLook {
  const { safeBox } = layout;
  return {
    fontPx: Math.max(layout.minTextPx, scaled(layout, design.fontPx)),
    minFontPx: layout.minTextPx,
    lineHeight: design.lineHeight,
    bottomY: safeBox.y + safeBox.height - scaled(layout, design.bottomInsetPx),
    safeBox,
    frame: layout.size,
    padPx: scaled(layout, design.padPx),
    textColor: design.textColor,
    highlightColor: design.highlightColor,
    uppercase: design.uppercase,
    lines: design.lines,
    treatment: scaledTreatment(layout, design.treatment),
    highlight: scaledHighlight(layout, design.highlight),
    ...extras(layout, design),
  };
}

/** A fixed shadow kind, or a glow treatment's coloured halo. */
export type CaptionShadow =
  'none' | 'soft' | 'strong' | { readonly glow: string; readonly blurPx: number };

/** A caption page ready to draw. */
export interface CaptionPaint {
  /** The region the painter returns, in frame pixels; text outside it is clipped. */
  readonly box: Rect;
  readonly fontPx: number;
  readonly runs: readonly TextRun[];
  /** Drawn under every run's fill; absent for no outline (and always for a box treatment). */
  readonly stroke?: CaptionStroke;
  /** The shadow under the lowest text layer. */
  readonly shadow: CaptionShadow;
  /** Drawn before any text: a box treatment's plates, then the highlight's pills. */
  readonly plates: readonly Plate[];
}

function shadowOf(treatment: Treatment): CaptionShadow {
  if (treatment.kind === 'glow') return { glow: treatment.color, blurPx: treatment.blurPx };
  if (treatment.kind === 'soft' || treatment.kind === 'strong') return treatment.kind;
  return 'none';
}

/**
 * Where caption lines are laid out, across: the safe box, narrowed by a plate's or pill's side
 * padding so plates and pills stay inside it, for pop by the popped word's growth, and by a
 * wobble's or glow's ink past the words. Layout's `maxWidth` and the paint's run origin use it.
 */
export function captionTextArea(look: CaptionLook): { x: number; width: number } {
  const inset = markInset(look);
  const width = look.safeBox.width - 2 * inset;
  const margin = popMargin(lookPeak(look), width) + inkMargin(look);
  return { x: look.safeBox.x + inset + margin, width: width - 2 * margin };
}

/** What bounds a grown run on this look; undefined unless its words grow. */
function popLimits(look: CaptionLook): PopLimits | undefined {
  const peak = lookPeak(look);
  if (peak <= 1) return undefined;
  const edgeRoom = popMargin(peak, look.safeBox.width - 2 * markInset(look));
  return { peak, edgeRoom, strokePx: popStrokePx(look) };
}

/** How the page's runs grow: the spoken one by the pop curve, emphasis ones by their scale. */
function growths(look: CaptionLook, popScale: number) {
  const limits = popLimits(look);
  if (limits === undefined) return { pop: undefined };
  if (look.highlight.kind === 'pop') return { pop: { scale: popScale, limits } };
  const { emphasisScale } = look;
  return { pop: undefined, emphasis: { scale: emphasisScale ?? 1, limits } };
}

/** `highlight` is compared by identity with the units the layout was built from. */
export function captionPaintFor(
  layout: CaptionLayout,
  highlight: CaptionUnit | undefined,
  look: CaptionLook,
): CaptionPaint {
  return captionPaintAt(layout, look, { unit: highlight, popScale: 1 });
}

/** The spoken unit on one frame, and its pop scale there (1 outside a pop). */
export interface CaptionMoment {
  readonly unit: CaptionUnit | undefined;
  readonly popScale: number;
  /** The frame's time, in output ms: a reveal look draws the units started by then. */
  readonly atMs?: number;
  /** The output frame grid timed highlights start on; absent: unsnapped times. */
  readonly rate?: FrameRate;
}

/** The page's marks on one frame; `shown` (the drawn unit count) only on a reveal look. */
export function pageMarks(
  layout: CaptionLayout,
  look: CaptionLook,
  moment: CaptionMoment,
): PageMarks {
  const order = pageUnits(layout.lines);
  const marks = { spoken: moment.unit, order, ...shapeMarks(look.highlight, moment) };
  const shown = revealedCount(look.highlight, marks, moment.atMs);
  return shown === undefined ? marks : { ...marks, shown };
}

/** The translation runs under the main lines, which end at `mainBottom`; none without one. */
function secondLine(layout: CaptionLayout, look: CaptionLook, mainBottom: number): TextRun[] {
  const { translation } = look;
  if (translation === undefined) return [];
  const top = mainBottom + translation.gapPx;
  return translationRuns(layout.translation, translation, {
    left: translationTextArea(look).x,
    top,
  });
}

type PlacedPiece = ReturnType<typeof lineBoxes>['pieces'][number];

interface PlacedMain {
  readonly lines: readonly LineBox[];
  readonly metrics: CaptionFontMetrics;
  readonly pieces: readonly PlacedPiece[];
  readonly marks: PageMarks;
}

/** A box treatment's plates around the main lines (or drawn words) and the second line. */
function boxPlates(treatment: Treatment, main: PlacedMain, second: PlacedTranslation): Plate[] {
  if (treatment.kind !== 'box') return [];
  const { lines, metrics, pieces, marks } = main;
  const words = pieces.filter((piece) => isShown(piece.unit, marks));
  const plates = platesFor({ lines, metrics, box: treatment, words });
  return withTranslationPlates(plates, second, treatment);
}

/** How the page's main lines stack: the first line's top, the pitch, and the translation's room below. */
export function pageRows(layout: CaptionLayout, look: CaptionLook) {
  const lineHeightPx = linePitchPx(layout, look.lineHeight);
  const belowPx = translationReservePx(look.translation, layout.translation);
  const top = look.bottomY - belowPx - layout.lines.length * lineHeightPx;
  return { top, lineHeightPx, belowPx };
}

/** A caption page on one frame; the box never depends on the moment. */
export function captionPaintAt(
  layout: CaptionLayout,
  look: CaptionLook,
  moment: CaptionMoment,
): CaptionPaint {
  const { top, lineHeightPx, belowPx } = pageRows(layout, look);
  const marks = pageMarks(layout, look, moment);
  const left = captionTextArea(look).x;
  const rows = { left, top, lineHeightPx, marks, ...growths(look, moment.popScale) };
  const wipe = spokenWipe(look.highlight, moment.unit, moment);
  const runs = decorateRuns(placeRuns(layout, rows, look), look, {
    layout,
    marks,
    clock: moment,
    wipe,
  });
  const { treatment } = look;
  const { lines, pieces } = lineBoxes(layout, runs);
  const { metrics, fontPx } = layout;
  const below = secondLine(layout, look, look.bottomY - belowPx);
  const second = { layout: layout.translation, runs: below };
  const plates = [
    ...boxPlates(treatment, { lines, metrics, pieces, marks }, second),
    ...pillsFor({ runs: pieces, marks, metrics, ...(wipe === undefined ? {} : { wipe }) }, look),
  ];
  const page = { top, count: layout.lines.length, lineHeightPx, metrics };
  const box = paintBox(look, { lines: page, belowPx, plates });
  const shadow = shadowOf(treatment);
  const paint = { box, fontPx, runs: drawOrder([...runs, below]), shadow, plates };
  const stroked = look.stroke !== undefined && treatment.kind !== 'box';
  return stroked ? { ...paint, stroke: look.stroke } : paint;
}
