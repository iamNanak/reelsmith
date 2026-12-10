import type { EngineError } from '@reelsmith/schema';
import { maxLinesOf } from './caption-axes.js';
import { bottomRange, type Check, type Fail } from './caption-look.js';
import type { CaptionDesign } from './caption-paint.js';
import { lookPeak } from './caption-pop.js';
import { designReservePx } from './caption-translation-paint.js';
import { safeBox, type Size } from './geometry.js';
import type { JsonObject } from './lottie-json.js';

type Axes = Pick<CaptionDesign, 'lines' | 'treatment' | 'highlight' | 'emphasisScale'>;

/** Lines a page may hold and the extra height above them (plate padding, pop headroom). */
export function roomFor(axes: Axes, json: JsonObject): NonNullable<Check['room']> {
  const lines = maxLinesOf(axes.lines);
  const plate = axes.treatment.kind === 'box' ? axes.treatment.padY : 0;
  const lineHeightPx = (json.sizePx as number) * (json.lineHeight as number);
  const pop = (lineHeightPx * (lookPeak(axes) - 1)) / 2;
  return { lines, extraTopPx: plate + pop };
}

export interface CaptionFit {
  readonly ok: boolean;
  /** The bottomY range that fits, design pixels. */
  readonly top: number;
  readonly bottom: number;
}

/**
 * Whether a caption design fits its safe box: its lines, any plate or pop headroom above them
 * and, when the design has one, the translation block below them must all sit between the safe
 * box's top and bottom, ending at bottomY. Preset parsing and the plan's tweaks both use it.
 * Pure.
 */
export function captionFit(design: CaptionDesign, designSize: Size): CaptionFit {
  const lineHeightPx = Math.round(design.fontPx * design.lineHeight);
  const room = roomFor(design, { sizePx: design.fontPx, lineHeight: design.lineHeight });
  const below = design.translation === undefined ? 0 : designReservePx(design.translation);
  const withBlock = { ...room, extraTopPx: room.extraTopPx + below };
  const { top, bottom } = bottomRange(designSize, withBlock, lineHeightPx);
  const box = safeBox(designSize);
  const bottomY = box.y + box.height - design.bottomInsetPx;
  return { ok: bottomY >= top && bottomY <= bottom, top, bottom };
}

/** A captions.json design with a translation block must leave it room; undefined when it does. */
export function translationRoomProblem(
  design: CaptionDesign,
  check: { readonly fail: Fail; readonly designSize: Size },
): EngineError | undefined {
  if (design.translation === undefined) return undefined;
  const fit = captionFit(design, check.designSize);
  if (fit.ok) return undefined;
  const range = `${String(fit.top)} to ${String(fit.bottom)}`;
  return check.fail(
    'bottomY',
    `must keep the caption lines and the translation block under them inside the safe box (${range})`,
    'Move bottomY down, or make the translation smaller (sizePx, maxLines, gapPx).',
  );
}
