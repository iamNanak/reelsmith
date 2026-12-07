import type { CaptionLayout } from './caption-layout.js';
import type { CaptionUnit } from './caption-units.js';
import { MIN_TEXT_PX, SAFE_BOX_9X16, type Rect } from './geometry.js';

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
  readonly textColor: string;
  readonly highlightColor: string;
}

/** Phase 1 caption look until styles carry their own (white, yellow highlight). */
export const DEFAULT_CAPTION_LOOK: CaptionLook = {
  fontPx: 88,
  minFontPx: MIN_TEXT_PX,
  lineHeight: 1.3,
  bottomY: 1480,
  safeBox: SAFE_BOX_9X16,
  padPx: 24,
  textColor: '#FFFFFF',
  highlightColor: '#FFD600',
};

/** One piece of caption text at its top-left corner, in frame pixels. */
export interface TextRun {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  /** '#RRGGBB'. */
  readonly color: string;
}

/** A caption page ready to draw. */
export interface CaptionPaint {
  /** The region the painter returns, in frame pixels; text outside it is clipped. */
  readonly box: Rect;
  readonly fontPx: number;
  readonly runs: readonly TextRun[];
}

function colorFor(unit: CaptionUnit, highlight: CaptionUnit | undefined, look: CaptionLook) {
  return unit === highlight || unit.emphasis ? look.highlightColor : look.textColor;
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
  return { box, fontPx: layout.fontPx, runs };
}
