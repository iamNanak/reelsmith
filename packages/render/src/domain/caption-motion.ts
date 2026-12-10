import type { FrameRate } from '@reelsmith/schema';
import { revealsWords, type Highlight } from './caption-axes.js';
import { shownAtMs } from './caption-frame.js';
import type { PageMarks } from './caption-highlight.js';
import type { CaptionUnit } from './caption-units.js';

/**
 * The timed highlights' state on one frame: how far the spoken word's wipe has gone (`fill`,
 * `marker`) and how far each word's entrance has got (`build`). Times start on the first frame
 * that shows a word, as pop's do, and every value is rounded to 1/1000, so the caption pass can
 * key its repaint on them and a frame looks the same whether or not the one before was drawn.
 * Pure.
 */
export interface MotionClock {
  /** The output frame grid; absent: times are used as they are. */
  readonly rate?: FrameRate;
  /** The frame's start, output ms; absent: every motion has finished. */
  readonly atMs?: number;
}

/** A word's entrance on one frame: its opacity and how far below its place it still is. */
export interface Entrance {
  readonly alpha: number;
  readonly dy: number;
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function thousandths(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
}

function shownAt(clock: MotionClock, ms: number): number {
  return clock.rate === undefined ? ms : shownAtMs(clock.rate, ms);
}

/** The eased share of a `ms`-long motion that began when `unit` first showed. */
function progress(unit: CaptionUnit, clock: MotionClock, ms: number): number {
  if (clock.atMs === undefined || ms <= 0) return 1;
  return thousandths(easeOutCubic((clock.atMs - shownAt(clock, unit.startMs)) / ms));
}

/**
 * How far across the spoken unit the highlight has wiped, 0–1: `fill` over the time the word is
 * said (linear, like a karaoke bar), `marker` over its `ms` (eased). Undefined for other
 * highlights and between words.
 */
export function spokenWipe(
  highlight: Highlight,
  unit: CaptionUnit | undefined,
  clock: MotionClock,
): number | undefined {
  if (unit === undefined) return undefined;
  if (highlight.kind === 'marker') return progress(unit, clock, highlight.ms);
  if (highlight.kind !== 'fill') return undefined;
  if (clock.atMs === undefined) return 1;
  const first = shownAt(clock, unit.startMs);
  const span = shownAt(clock, unit.endMs) - first;
  return span <= 0 ? 1 : thousandths((clock.atMs - first) / span);
}

/** A `build` unit's entrance on this frame; undefined once it is in place (and for other kinds). */
export function entranceOf(
  highlight: Highlight,
  unit: CaptionUnit,
  clock: MotionClock,
): Entrance | undefined {
  if (highlight.kind !== 'build') return undefined;
  const alpha = progress(unit, clock, highlight.ms);
  if (alpha >= 1) return undefined;
  return { alpha, dy: Math.round(highlight.risePx * (1 - alpha)) };
}

/**
 * What a timed highlight's frame depends on beyond the page, the lit unit and the shown count,
 * as a key: equal keys paint the same. Undefined for every other highlight (nothing to add).
 */
export function motionKey(
  highlight: Highlight,
  marks: PageMarks,
  clock: MotionClock,
): string | undefined {
  const wipe = spokenWipe(highlight, marks.spoken, clock);
  if (wipe !== undefined) return String(wipe);
  if (!revealsWords(highlight) || highlight.kind === 'reveal') return undefined;
  const shown = marks.order.slice(0, marks.shown ?? marks.order.length);
  return shown.map((unit) => entranceOf(highlight, unit, clock)?.alpha ?? 1).join(',');
}
