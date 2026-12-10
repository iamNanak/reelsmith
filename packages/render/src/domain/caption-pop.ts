import type { FrameRate } from '@reelsmith/schema';
import type { CaptionFontMetrics } from '../ports/text-measurer.port.js';
import type { Highlight, PopCurve } from './caption-axes.js';
import { shownAtMs } from './caption-frame.js';
import { firstFrameAtOrAfter, frameStartMs } from './frame-clock.js';
import type { CaptionUnit } from './caption-units.js';

/**
 * The pop highlight: the spoken unit grows about its centre to the preset's scale and back,
 * on a fixed engine curve. Pure; the caption pass picks the scale for a frame, the paint
 * places the scaled run and reserves room for it, the painter only draws.
 */

/** The share of the pop's length at which the word is largest. */
const PEAK_AT = 0.35;

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

/**
 * The scale `elapsedMs` into a pop of `durationMs`: 1 at the start, `peak` at 35 %, back to 1
 * at the end; 1 outside the pop.
 */
export function popScaleAt(peak: number, elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0) return 1;
  const p = elapsedMs / durationMs;
  if (p < 0 || p >= 1) return 1;
  const growth = peak - 1;
  if (p < PEAK_AT) return 1 + growth * easeOutCubic(p / PEAK_AT);
  return 1 + growth * (1 - easeInOutQuad((p - PEAK_AT) / (1 - PEAK_AT)));
}

/**
 * The `slam` curve `elapsedMs` into a pop of `durationMs`: `peak` on the first frame, eased
 * back to 1 by the end; 1 outside the pop.
 */
export function slamScaleAt(peak: number, elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0) return 1;
  const p = elapsedMs / durationMs;
  if (p < 0 || p >= 1) return 1;
  return 1 + (peak - 1) * (1 - easeOutCubic(p));
}

function curveAt(curve: PopCurve | undefined) {
  return curve === 'slam' ? slamScaleAt : popScaleAt;
}

export interface PopClock {
  readonly rate: FrameRate;
  readonly atMs: number;
}

/** The start of the last frame that shows the unit, in whole ms (as `shownAtMs`). */
function lastShownMs(rate: FrameRate, unit: CaptionUnit): number {
  const last = firstFrameAtOrAfter(rate, unit.highlightEndMs) - 1;
  return Math.round(frameStartMs(rate, last));
}

/**
 * The spoken unit's scale on the frame at `atMs`. The pop starts on the first frame that shows
 * the unit (so every frame rate gets the same shape) and lasts the preset's ms, or, for a unit
 * shown for less than that, until its last shown frame, which is then back at exactly 1 (no
 * snap when the next word lights). All times in whole frame-start ms. 1 for other highlights
 * and between words.
 */
export function popScaleFor(
  highlight: Highlight,
  unit: CaptionUnit | undefined,
  clock: PopClock,
): number {
  if (highlight.kind !== 'pop' || unit === undefined) return 1;
  const first = shownAtMs(clock.rate, unit.startMs);
  const elapsed = Math.round(clock.atMs) - first;
  const duration = Math.min(highlight.ms, lastShownMs(clock.rate, unit) - first);
  return curveAt(highlight.curve)(highlight.scale, elapsed, duration);
}

/** The share of a word gap a popped word always leaves clear of its neighbour's ink. */
export const POP_CLEARANCE = 0.25;

/**
 * The ink a popped run and its neighbour add on top of the scaled letters: the popped outline
 * (peak × stroke), the neighbour's own (stroke) and one pixel for the runs' rounding.
 */
function popInk(pop: { readonly peak: number; readonly strokePx: number }): number {
  return (1 + pop.peak) * pop.strokePx + 1;
}

/** The outline round every caption run on a look: none under a box treatment's plates. */
export function popStrokePx(look: {
  readonly treatment: { readonly kind: string };
  readonly stroke?: { readonly widthPx: number };
}): number {
  return look.treatment.kind === 'box' ? 0 : (look.stroke?.widthPx ?? 0);
}

/** Pop spacing `full` in layout: the preset's peak and the outline its runs are drawn with. */
export interface SpacedPop {
  readonly peak: number;
  readonly strokePx: number;
}

/**
 * Pop spacing `full`: how much wider than a plain space to make the gap on each side of a word
 * of `width`, so the word at its full peak passes `runPeak` uncapped. The gap needs
 * ((peak − 1) × width / 2 + ink) / (1 − POP_CLEARANCE); the space already gives `space` of it.
 * Whole pixels, rounded up, so the float sums of layout never land a hair short.
 */
export function spacedPad(width: number, space: number, pop: SpacedPop): number {
  const need = ((pop.peak - 1) * width) / 2 + popInk(pop);
  return Math.max(0, Math.ceil(need / (1 - POP_CLEARANCE) - space));
}

/** What bounds one popped run's growth. */
export interface PopLimits {
  /** The preset's peak scale. */
  readonly peak: number;
  /** Room each side of a run with no neighbour there (a line end): `popMargin`. */
  readonly edgeRoom: number;
  /** The outline width drawn round every run (0 for none). */
  readonly strokePx: number;
}

/** A run's width and its gaps to the pieces beside it on its line (undefined at a line end). */
export interface RunFit {
  readonly width: number;
  readonly leftGap: number | undefined;
  readonly rightGap: number | undefined;
}

/**
 * The largest scale a run may reach: the preset's peak, or less where it would come closer
 * than POP_CLEARANCE of the word gap to a neighbour's ink. The popped outline grows with the
 * word (peak × stroke) and the neighbour has its own (stroke); one pixel more covers the runs'
 * rounding. Never below 1.
 */
export function runPeak(fit: RunFit, limits: PopLimits): number {
  const ink = popInk(limits);
  const side = (gap: number | undefined) =>
    gap === undefined ? limits.edgeRoom : gap * (1 - POP_CLEARANCE) - ink;
  const room = Math.min(side(fit.leftGap), side(fit.rightGap));
  if (fit.width <= 0) return limits.peak;
  return Math.max(1, Math.min(limits.peak, 1 + (2 * room) / fit.width));
}

/** The curve's scale for a run whose own peak is `capped`: the same shape, a smaller growth. */
export function cappedScale(scale: number, capped: number, peak: number): number {
  if (peak <= 1) return 1;
  return 1 + ((scale - 1) * (capped - 1)) / (peak - 1);
}

/** A popped run's scale and the point it scales about (the middle of its capitals). */
export interface RunPop {
  readonly scale: number;
  readonly pivotX: number;
  readonly pivotY: number;
}

/** Where a run of `width` at (`x`, `y`) scales about. */
export function runPop(
  run: { readonly x: number; readonly y: number; readonly width: number },
  metrics: CaptionFontMetrics,
  scale: number,
): RunPop {
  const pivotY = run.y + metrics.ascent - metrics.capHeight / 2;
  return { scale, pivotX: run.x + run.width / 2, pivotY };
}

/**
 * The largest scale any word on a look reaches: a pop's peak, else the emphasis scale; 1 when
 * no word grows. A preset never has both (parsing refuses it).
 */
export function lookPeak(look: {
  readonly highlight: Highlight;
  readonly emphasisScale?: number;
}): number {
  if (look.highlight.kind === 'pop') return look.highlight.scale;
  return look.emphasisScale ?? 1;
}

/**
 * How far in from each side of `width` a look whose words grow to `peak` lays its lines out, so
 * a word at a line end at that scale stays inside `width` (a word is never wider than its
 * line). One pixel more for the run's rounding. 0 when no word grows.
 */
export function popMargin(peak: number, width: number): number {
  if (peak <= 1) return 0;
  return Math.ceil((width - width / peak) / 2) + 1;
}

/**
 * The rows a page's grown glyphs can reach at `scale` (the look's peak), whatever word is lit:
 * from the first line's scaled ascent (accents and tall glyphs reach above the capitals) to the
 * last line's scaled descent. Undefined when no word grows and for a page without lines.
 */
export function poppedRows(
  scale: number,
  page: {
    readonly top: number;
    readonly count: number;
    readonly lineHeightPx: number;
    readonly metrics: CaptionFontMetrics;
  },
): { top: number; bottom: number } | undefined {
  if (scale <= 1 || page.count === 0) return undefined;
  const { metrics } = page;
  const half = metrics.capHeight / 2;
  const first = page.top + metrics.ascent - half;
  const last = first + (page.count - 1) * page.lineHeightPx;
  return {
    top: Math.floor(first - scale * (metrics.ascent - half)),
    bottom: Math.ceil(last + scale * (half + metrics.descent)),
  };
}
