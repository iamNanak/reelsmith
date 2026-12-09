import {
  DEFAULT_LINE_RULE,
  type Highlight,
  type LineRule,
  type TranslationDesign,
  type Treatment,
} from './caption-axes.js';
import { pageUnits, pillsFor, revealedCount, type PageMarks } from './caption-highlight.js';
import { markedRows, markPad, platesFor, type PageLines, type Plate } from './caption-plates.js';
import type { CaptionLayout } from './caption-layout.js';
import { popMargin, poppedRows, popStrokePx, type PopLimits } from './caption-pop.js';
import { drawOrder, lineBoxes, placeRuns, type TextRun } from './caption-runs.js';
import type { CaptionUnit } from './caption-units.js';
import { scaled, type FrameLayout } from './frame-layout.js';
import { clampRect, unionRect, type Rect, type Size } from './geometry.js';

/**
 * Turns a laid-out caption page into exact text positions and colours, so the painter only
 * draws. Lines are stacked upwards from `bottomY`, inside the platform safe zone.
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

/** The optional parts of a design, carried over as they are (the stroke width scales). */
function extras(layout: FrameLayout, design: CaptionDesign) {
  const { emphasisColor, fontFamily, stroke } = design;
  return {
    ...(emphasisColor === undefined ? {} : { emphasisColor }),
    ...(fontFamily === undefined ? {} : { fontFamily }),
    ...(stroke === undefined
      ? {}
      : { stroke: { color: stroke.color, widthPx: Math.max(1, scaled(layout, stroke.widthPx)) } }),
  };
}

/** A box treatment's sizes scale with the canvas; every other treatment is copied. */
function scaledTreatment(layout: FrameLayout, treatment: Treatment): Treatment {
  if (treatment.kind !== 'box') return treatment;
  return {
    ...treatment,
    radiusPx: scaled(layout, treatment.radiusPx),
    padX: scaled(layout, treatment.padX),
    padY: scaled(layout, treatment.padY),
  };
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
    highlight: design.highlight,
    ...extras(layout, design),
  };
}

export type CaptionShadow = 'none' | 'soft' | 'strong';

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

const SHADOW_OF: Record<Treatment['kind'], CaptionShadow> = {
  none: 'none',
  soft: 'soft',
  strong: 'strong',
  outline: 'none',
  box: 'none',
};

/**
 * Where caption lines are laid out, across: the safe box, narrowed by a plate's or pill's side
 * padding so plates and pills stay inside it, and for pop by the popped word's growth. Layout's
 * `maxWidth` and the paint's run origin both use it.
 */
export function captionTextArea(look: CaptionLook): { x: number; width: number } {
  const inset = markPad(look)?.padX ?? 0;
  const width = look.safeBox.width - 2 * inset;
  const margin = popMargin(look.highlight, width);
  return { x: look.safeBox.x + inset + margin, width: width - 2 * margin };
}

/** What bounds a popped run on this look; undefined unless the look pops. */
function popLimits(look: CaptionLook): PopLimits | undefined {
  const { highlight, safeBox } = look;
  if (highlight.kind !== 'pop') return undefined;
  const edgeRoom = popMargin(highlight, safeBox.width - 2 * (markPad(look)?.padX ?? 0));
  return { peak: highlight.scale, edgeRoom, strokePx: popStrokePx(look) };
}

/** Room for a pop look's popped glyphs (and their shadow pad) on every line of the page. */
function popReserve(look: CaptionLook, page: PageLines): Rect[] {
  const rows = poppedRows(look.highlight, page);
  if (rows === undefined) return [];
  const { padPx, safeBox } = look;
  const y = rows.top - padPx;
  const height = rows.bottom + padPx - y;
  return [{ x: safeBox.x - padPx, y, width: safeBox.width + 2 * padPx, height }];
}

/**
 * The text band plus padPx all round, grown to hold every plate and pill the look can draw on
 * this page whatever word is lit (so the caption box never depends on the highlight state),
 * then cut to the frame.
 */
function paintBox(look: CaptionLook, page: PageLines, plates: Plate[]): Rect {
  const height = page.count * page.lineHeightPx;
  const band = {
    x: look.safeBox.x - look.padPx,
    y: page.top - look.padPx,
    width: look.safeBox.width + 2 * look.padPx,
    height: height + 2 * look.padPx,
  };
  const pad = markPad(look);
  const rows = pad === undefined ? undefined : markedRows(page, pad.padY);
  const reserved =
    rows === undefined
      ? []
      : [
          {
            x: look.safeBox.x,
            y: rows.top,
            width: look.safeBox.width,
            height: rows.bottom - rows.top,
          },
        ];
  return clampRect(
    unionRect([band, ...reserved, ...popReserve(look, page), ...plates.map((plate) => plate.rect)]),
    look.frame,
  );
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
}

/** The page's marks on one frame; `shown` (the drawn unit count) only on a reveal look. */
export function pageMarks(
  layout: CaptionLayout,
  look: CaptionLook,
  moment: CaptionMoment,
): PageMarks {
  const marks = { spoken: moment.unit, order: pageUnits(layout.lines) };
  const shown = revealedCount(look.highlight, marks, moment.atMs);
  return shown === undefined ? marks : { ...marks, shown };
}

/** A caption page on one frame; the box never depends on the moment. */
export function captionPaintAt(
  layout: CaptionLayout,
  look: CaptionLook,
  moment: CaptionMoment,
): CaptionPaint {
  const lineHeightPx = Math.round(layout.fontPx * look.lineHeight);
  const top = look.bottomY - layout.lines.length * lineHeightPx;
  const marks = pageMarks(layout, look, moment);
  const limits = popLimits(look);
  const pop = limits === undefined ? undefined : { scale: moment.popScale, limits };
  const left = captionTextArea(look).x;
  const runs = placeRuns(layout, { left, top, lineHeightPx, marks, pop }, look);
  const { treatment } = look;
  const { lines, pieces } = lineBoxes(layout, runs);
  const { metrics, fontPx } = layout;
  const plates = [
    ...(treatment.kind === 'box' ? platesFor({ lines, metrics, box: treatment }) : []),
    ...pillsFor({ runs: pieces, marks, metrics }, look),
  ];
  const page = { top, count: layout.lines.length, lineHeightPx, metrics };
  const box = paintBox(look, page, plates);
  const paint = { box, fontPx, runs: drawOrder(runs), shadow: SHADOW_OF[treatment.kind], plates };
  const stroked = look.stroke !== undefined && treatment.kind !== 'box';
  return stroked ? { ...paint, stroke: look.stroke } : paint;
}
