import {
  isAccentKind,
  PUNCH_LEAD_MS,
  toOutputMs,
  type AccentKind,
  type CameraMove,
  type Timeline,
} from '@reelsmith/schema';
import { easeInOut } from './camera-schedule.js';

/** How fast each accent settles: the peak's excess scale falls by e every 1/rate seconds. */
const DECAY_PER_SECOND: Readonly<Record<AccentKind, number>> = { punch: 4, hit: 5 };
/** The last 100 ms ease the remaining excess to exactly 1, so the accent never ends in a jump. */
const TAIL_MS = 100;

export interface AccentSpec {
  readonly kind: AccentKind;
  readonly scale: number;
  /** range.endMs − range.startMs: the moment until the accent is fully over. */
  readonly lengthMs: number;
}

/** One accent in OUTPUT time: when it starts to show, its moment, and when it is over. */
export interface AccentWindow {
  readonly move: CameraMove;
  readonly startMs: number;
  readonly momentMs: number;
  readonly endMs: number;
}

/** Slow in, slow out on a half sine: 0 → 1. */
function sineEase(progress: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * progress);
}

/** 0 → 1 of the peak's excess at `t` ms after the moment (before the tail). */
function envelope(spec: AccentSpec, t: number): number {
  if (t < 0) {
    return spec.kind === 'punch' ? sineEase((t + PUNCH_LEAD_MS) / PUNCH_LEAD_MS) : 0;
  }
  const decay = Math.exp((-DECAY_PER_SECOND[spec.kind] * t) / 1000);
  const tailStart = spec.lengthMs - TAIL_MS;
  return t < tailStart ? decay : decay * (1 - easeInOut((t - tailStart) / TAIL_MS));
}

/**
 * The designed accent curve: the camera scale `t` ms after the moment. A punch eases in over
 * the 120 ms before it; a hit is at its peak on the moment's first frame. Both decay
 * exponentially and are exactly 1 from `lengthMs` on. No randomness: the same plan gives the
 * same frames.
 */
export function accentCurve(spec: AccentSpec, t: number): number {
  const lead = spec.kind === 'punch' ? PUNCH_LEAD_MS : 0;
  if (t < -lead || t >= spec.lengthMs) return 1;
  return 1 + (spec.scale - 1) * envelope(spec, t);
}

function windowFor(move: CameraMove, timeline: Timeline): AccentWindow[] {
  const momentMs = toOutputMs(timeline, move.range.startMs);
  if (momentMs === undefined) return [];
  const lead = move.kind === 'punch' ? PUNCH_LEAD_MS : 0;
  const lengthMs = move.range.endMs - move.range.startMs;
  return [{ move, startMs: Math.max(0, momentMs - lead), momentMs, endMs: momentMs + lengthMs }];
}

/**
 * Every accent (punch, hit) placed in OUTPUT time. The moment is where range.startMs lands
 * after the cuts; the accent then runs for its source length on output time, so a cut during
 * its decay changes the footage but not the zoom. An accent whose moment is cut is dropped
 * (plan checks warn with CAMERA_ACCENT_CUT).
 */
export function accentWindows(moves: readonly CameraMove[], timeline: Timeline): AccentWindow[] {
  return moves
    .filter((move) => isAccentKind(move.kind))
    .flatMap((move) => windowFor(move, timeline))
    .sort((a, b) => a.startMs - b.startMs);
}

/** The accent on at `outputMs` and the scale factor it adds, or undefined when none is. */
export function accentAt(
  windows: readonly AccentWindow[],
  outputMs: number,
): { move: CameraMove; factor: number } | undefined {
  const window = windows.find((w) => w.startMs <= outputMs && outputMs < w.endMs);
  if (window === undefined || !isAccentKind(window.move.kind)) return undefined;
  const { kind, scale, range } = window.move;
  const spec = { kind, scale, lengthMs: range.endMs - range.startMs };
  return { move: window.move, factor: accentCurve(spec, outputMs - window.momentMs) };
}

/** The source moment shown at `outputMs`: the reverse of toOutputMs, clamped to kept footage. */
export function toSourceMs(timeline: Timeline, outputMs: number): number {
  const { segments } = timeline;
  for (const segment of segments) {
    const length = segment.sourceEndMs - segment.sourceStartMs;
    if (outputMs < segment.outputStartMs + length) {
      return segment.sourceStartMs + Math.max(0, outputMs - segment.outputStartMs);
    }
  }
  return segments.at(-1)?.sourceEndMs ?? 0;
}
