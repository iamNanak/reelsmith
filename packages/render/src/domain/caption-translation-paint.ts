import type { Treatment, TranslationDesign } from './caption-axes.js';
import { platesFor, type Plate } from './caption-plates.js';
import type { TextRun } from './caption-runs.js';
import type { TranslationLayout } from './caption-translation-layout.js';
import { scaled, type FrameLayout } from './frame-layout.js';
import { minTranslationPx, unionRect, type Rect } from './geometry.js';

/**
 * Where the translated second line sits. It is the bottom of the caption block (its bottom row
 * ends at the look's `bottomY`) and the main lines stack upward from a gap above it. Its height
 * is fixed, `maxLines` rows at the look's size, on every page of a reel that draws a
 * translation, so the main line never jumps between one- and two-line translations or gaps.
 * Only a segment that took extra lines at the floor size makes its pages taller. Pure.
 */
export interface TranslationLook {
  readonly fontPx: number;
  /** The translation floor on this canvas (60 px at 1920 high). */
  readonly minFontPx: number;
  readonly lineHeight: number;
  /** Between the last main line and the first translation row, frame pixels. */
  readonly gapPx: number;
  readonly maxLines: 1 | 2 | 3;
  readonly color: string;
  readonly uppercase: boolean;
  readonly fontFamily?: string;
}

/** The translation design on one canvas: sizes scale with it, text never below its floor. */
export function translationLookFor(
  layout: FrameLayout,
  design: TranslationDesign,
): TranslationLook {
  const minFontPx = minTranslationPx(layout.size.height);
  const { lineHeight, maxLines, color, uppercase, fontFamily } = design;
  return {
    fontPx: Math.max(minFontPx, scaled(layout, design.sizePx)),
    minFontPx,
    lineHeight,
    gapPx: scaled(layout, design.gapPx),
    maxLines,
    color,
    uppercase,
    ...(fontFamily === undefined ? {} : { fontFamily }),
  };
}

function rowPx(fontPx: number, lineHeight: number): number {
  return Math.round(fontPx * lineHeight);
}

/** The block a translation design reserves below the main lines, in design pixels. */
export function designReservePx(design: TranslationDesign): number {
  return design.gapPx + design.maxLines * rowPx(design.sizePx, design.lineHeight);
}

/**
 * Height under the main lines on one page: the gap plus `maxLines` rows at the look's size, or
 * the page's own rows when its translation took more. 0 when the look draws no translation.
 */
export function translationReservePx(
  look: TranslationLook | undefined,
  layout?: TranslationLayout,
): number {
  if (look === undefined) return 0;
  const fixed = look.maxLines * rowPx(look.fontPx, look.lineHeight);
  const used =
    layout === undefined ? 0 : layout.lines.length * rowPx(layout.fontPx, look.lineHeight);
  return look.gapPx + Math.max(fixed, used);
}

/**
 * Where translation lines are laid out, across: the safe box, narrowed by a box treatment's
 * side padding so its plates stay inside. Never by a pill or pop margin: the second line is
 * never highlighted.
 */
export function translationTextArea(look: {
  readonly safeBox: Rect;
  readonly treatment: Treatment;
}): { x: number; width: number } {
  const inset = look.treatment.kind === 'box' ? look.treatment.padX : 0;
  return { x: look.safeBox.x + inset, width: look.safeBox.width - 2 * inset };
}

/**
 * The translation lines as text runs from `top` down, at the layout's size, in the look's
 * colour: never highlighted, never hidden, never popped. None for a page without a segment.
 */
export function translationRuns(
  layout: TranslationLayout | undefined,
  look: TranslationLook,
  at: { readonly left: number; readonly top: number },
): TextRun[] {
  if (layout === undefined) return [];
  const { fontPx } = layout;
  const row = rowPx(fontPx, look.lineHeight);
  return layout.lines.map((line, index) => ({
    text: line.text,
    x: Math.round(at.left + line.x),
    y: at.top + index * row,
    color: look.color,
    fontPx,
  }));
}

/** The second line as the paint placed it: its layout and its runs, line for line. */
export interface PlacedTranslation {
  readonly layout: TranslationLayout | undefined;
  readonly runs: readonly TextRun[];
}

/**
 * A box treatment's plates with the second line added, in the same colour and padding (rows
 * from the translation font's metrics): `line` adds one plate per translation line, `block`
 * grows the main block's plate to hold both blocks. The main plates when there is no segment.
 */
export function withTranslationPlates(
  main: readonly Plate[],
  second: PlacedTranslation,
  box: Extract<Treatment, { kind: 'box' }>,
): Plate[] {
  const { layout, runs } = second;
  if (layout === undefined || runs.length === 0) return [...main];
  const lines = runs.map((run, at) => ({
    x: run.x,
    y: run.y,
    width: Math.round(layout.lines[at]?.width ?? 0),
  }));
  const own = platesFor({ lines, metrics: layout.metrics, box });
  const [block] = main;
  const [around] = own;
  if (box.shape !== 'block' || block === undefined || around === undefined) {
    return [...main, ...own];
  }
  return [{ ...block, rect: unionRect([block.rect, around.rect]) }];
}
