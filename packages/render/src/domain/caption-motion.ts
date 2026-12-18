import type { FrameRate } from '@reelsmith/schema';
import { ease, motionTiming } from '@reelsmith/viz';
import { revealsWords, type Highlight } from './caption-axes.js';
import { shownAtMs } from './caption-frame.js';
import type { PageMarks } from './caption-highlight.js';
import { shapeKey } from './caption-shape-pills.js';
import type { CaptionUnit } from './caption-units.js';

/** Timed highlight state per frame, rounded to 1/1000 so a frame paints alike in any order. */
export interface MotionClock {
  /** The output frame grid; absent: times are used as they are. */
  readonly rate?: FrameRate;
  /** The frame's start, output ms; absent: every motion has finished. */
  readonly atMs?: number;
}

/** A word's entrance on one frame: its opacity, how far below its place and how blurred it still is. */
export interface Entrance {
  readonly alpha: number;
  readonly dy: number;
  /** Only on a blur-in build: the blur still on the word, px. */
  readonly blurPx?: number;
}

/** Caption words enter on the shared motion table's caption-word curve. */
const WORD = motionTiming('caption-word');

function thousandths(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
}

function shownAt(clock: MotionClock, ms: number): number {
  return clock.rate === undefined ? ms : shownAtMs(clock.rate, ms);
}

/** The eased share of a `ms`-long motion that began when `unit` first showed. */
function progress(unit: CaptionUnit, clock: MotionClock, ms: number): number {
  if (clock.atMs === undefined || ms <= 0) return 1;
  return thousandths(ease(WORD.enter, (clock.atMs - shownAt(clock, unit.startMs)) / ms));
}

/** The spoken unit's wipe, 0–1: fill over its spoken time, marker over its eased ms. */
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
  const dy = Math.round(highlight.risePx * (1 - alpha));
  if (highlight.blurPx === undefined) return { alpha, dy };
  return { alpha, dy, blurPx: Math.round(highlight.blurPx * (1 - alpha) * 10) / 10 };
}

/** The repaint key a timed highlight (or a growing key-word shape) adds; undefined otherwise. */
export function motionKey(
  highlight: Highlight,
  marks: PageMarks,
  clock: MotionClock,
): string | undefined {
  const wipe = spokenWipe(highlight, marks.spoken, clock);
  if (wipe !== undefined) return String(wipe);
  const shapes = shapeKey(highlight, marks.order, clock);
  if (shapes !== undefined) return shapes;
  if (!revealsWords(highlight) || highlight.kind === 'reveal') return undefined;
  const shown = marks.order.slice(0, marks.shown ?? marks.order.length);
  return shown.map((unit) => entranceOf(highlight, unit, clock)?.alpha ?? 1).join(',');
}
