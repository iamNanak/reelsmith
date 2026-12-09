import {
  DEFAULT_LINE_RULE,
  type Highlight,
  type LineRule,
  type Treatment,
} from './caption-axes.js';
import type { CaptionLayout } from './caption-layout.js';
import type { CaptionUnit } from './caption-units.js';
import { scaled, type FrameLayout } from './frame-layout.js';
import type { Rect } from './geometry.js';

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
  /** Extra room around the text for the shadow. */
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

/** A caption page ready to draw. */
export interface CaptionPaint {
  /** The region the painter returns, in frame pixels; text outside it is clipped. */
  readonly box: Rect;
  readonly fontPx: number;
  readonly runs: readonly TextRun[];
  /** Drawn under every run's fill; absent for no outline. */
  readonly stroke?: CaptionStroke;
}

function colorFor(unit: CaptionUnit, highlight: CaptionUnit | undefined, look: CaptionLook) {
  if (unit === highlight) return look.highlightColor;
  return unit.emphasis ? (look.emphasisColor ?? look.highlightColor) : look.textColor;
}

/** `highlight` is compared by identity with the units the layout was built from. */
export function captionPaintFor(
  layout: CaptionLayout,
  highlight: CaptionUnit | undefined,
  look: CaptionLook,
): CaptionPaint {
  const lineHeightPx = Math.round(layout.fontPx * look.lineHeight);
  const top = look.bottomY - layout.lines.length * lineHeightPx;
  const runs = layout.lines.flatMap((line, index) =>
    line.pieces.map((piece) => ({
      text: piece.text,
      x: Math.round(look.safeBox.x + piece.x),
      y: top + index * lineHeightPx,
      color: colorFor(piece.unit, highlight, look),
    })),
  );
  const box = {
    x: look.safeBox.x - look.padPx,
    y: top - look.padPx,
    width: look.safeBox.width + 2 * look.padPx,
    height: layout.lines.length * lineHeightPx + 2 * look.padPx,
  };
  const paint = { box, fontPx: layout.fontPx, runs };
  return look.stroke === undefined ? paint : { ...paint, stroke: look.stroke };
}
