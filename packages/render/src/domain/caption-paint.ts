import {
  DEFAULT_LINE_RULE,
  type Highlight,
  type LineRule,
  type Treatment,
} from './caption-axes.js';
import type { CaptionFontMetrics } from '../ports/text-measurer.port.js';
import {
  pageUnits,
  pillsFor,
  plateRows,
  unitColor,
  type LineBox,
  type PageMarks,
  type Plate,
} from './caption-highlight.js';
import type { CaptionLayout } from './caption-layout.js';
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

/** One piece of caption text at its top-left corner, in frame pixels. */
interface TextRun {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  /** '#RRGGBB' or '#RRGGBBAA'. */
  readonly color: string;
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

type BoxTreatment = Extract<Treatment, { kind: 'box' }>;

const SHADOW_OF: Record<Treatment['kind'], CaptionShadow> = {
  none: 'none',
  soft: 'soft',
  strong: 'strong',
  outline: 'none',
  box: 'none',
};

/**
 * Where caption lines are laid out, across: the safe box, narrowed by a plate's side padding
 * so the plates stay inside it. Layout's `maxWidth` and the paint's run origin both use it.
 */
export function captionTextArea(look: CaptionLook): { x: number; width: number } {
  const inset = look.treatment.kind === 'box' ? look.treatment.padX : 0;
  return { x: look.safeBox.x + inset, width: look.safeBox.width - 2 * inset };
}

interface PlateInput {
  readonly lines: readonly LineBox[];
  readonly metrics: CaptionFontMetrics;
  readonly box: BoxTreatment;
}

/** One plate per line, or one around every line (as wide as the widest) for `block`. */
function platesFor({ lines, metrics, box }: PlateInput): Plate[] {
  const { padX, padY, radiusPx, color } = box;
  const plate = (x: number, width: number, rows: { top: number; bottom: number }): Plate => ({
    rect: { x: x - padX, y: rows.top, width: width + 2 * padX, height: rows.bottom - rows.top },
    radiusPx,
    color,
  });
  if (box.shape === 'line') {
    return lines.map((line) => plate(line.x, line.width, plateRows(line, metrics, padY)));
  }
  const [first] = lines;
  const last = lines.at(-1);
  if (first === undefined || last === undefined) return [];
  const width = Math.max(...lines.map((line) => line.width));
  const left = Math.min(...lines.map((line) => line.x));
  const rows = {
    top: plateRows(first, metrics, padY).top,
    bottom: plateRows(last, metrics, padY).bottom,
  };
  return [plate(left, width, rows)];
}

/** The text band plus padPx all round, grown to hold every plate, then cut to the frame. */
function paintBox(look: CaptionLook, text: { top: number; height: number }, plates: Plate[]) {
  const band = {
    x: look.safeBox.x - look.padPx,
    y: text.top - look.padPx,
    width: look.safeBox.width + 2 * look.padPx,
    height: text.height + 2 * look.padPx,
  };
  return clampRect(unionRect([band, ...plates.map((plate) => plate.rect)]), look.frame);
}

interface PageRows {
  readonly top: number;
  readonly lineHeightPx: number;
  readonly marks: PageMarks;
}

/** Every piece as a text run at its top-left corner, in its highlight colour; line by line. */
function placeRuns(layout: CaptionLayout, rows: PageRows, look: CaptionLook): TextRun[][] {
  const left = captionTextArea(look).x;
  return layout.lines.map((line, index) =>
    line.pieces.map((piece) => ({
      text: piece.text,
      x: Math.round(left + piece.x),
      y: rows.top + index * rows.lineHeightPx,
      color: unitColor(piece.unit, rows.marks, look),
    })),
  );
}

/** Each line's box (from its first run), and every piece with the line it sits on. */
function lineBoxes(layout: CaptionLayout, runs: readonly (readonly TextRun[])[]) {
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

/** `highlight` is compared by identity with the units the layout was built from. */
export function captionPaintFor(
  layout: CaptionLayout,
  highlight: CaptionUnit | undefined,
  look: CaptionLook,
): CaptionPaint {
  const lineHeightPx = Math.round(layout.fontPx * look.lineHeight);
  const top = look.bottomY - layout.lines.length * lineHeightPx;
  const marks = { spoken: highlight, order: pageUnits(layout.lines) };
  const runs = placeRuns(layout, { top, lineHeightPx, marks }, look);
  const { treatment } = look;
  const { lines, pieces } = lineBoxes(layout, runs);
  const { metrics, fontPx } = layout;
  const plates = [
    ...(treatment.kind === 'box' ? platesFor({ lines, metrics, box: treatment }) : []),
    ...pillsFor({ runs: pieces, marks, fontPx, metrics }, look),
  ];
  const box = paintBox(look, { top, height: layout.lines.length * lineHeightPx }, plates);
  const paint = { box, fontPx, runs: runs.flat(), shadow: SHADOW_OF[treatment.kind], plates };
  const stroked = look.stroke !== undefined && treatment.kind !== 'box';
  return stroked ? { ...paint, stroke: look.stroke } : paint;
}
