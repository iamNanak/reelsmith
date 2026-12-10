import type { FrameRate, TimelineSegment } from '@reelsmith/schema';
import { firstFrameAtOrAfter } from './frame-clock.js';

/** The transitions the engine draws at a hard cut. */
export const TRANSITION_KINDS = [
  'flash-white',
  'flash-black',
  'blur',
  'push',
  'zoom-through',
  'glitch',
] as const;

export type TransitionKind = (typeof TRANSITION_KINDS)[number];

/** `none` draws plain cuts, `auto` picks a kind per cut, a kind uses that one. */
export type TransitionMode = 'none' | 'auto' | TransitionKind;

/** What `auto` rotates through, in order: the calm ones (glitch and the dip to black are opt-in). */
export const AUTO_KINDS: readonly TransitionKind[] = [
  'zoom-through',
  'flash-white',
  'push',
  'blur',
];

/** At most one transition per this many ms, so most cuts stay plain cuts. */
export const MIN_GAP_MS = 6000;
/** No transition this close to the start or end of the reel (the hook and the last word). */
const EDGE_MS = 1500;
/** Half the transition: this long before the cut and this long after it. */
export const HALF_MS = 160;

export interface ScheduledTransition {
  readonly kind: TransitionKind;
  /** The first output frame after the cut. */
  readonly cutFrame: number;
  /** Frames on each side of the cut. */
  readonly halfFrames: number;
  /** Which transition this is, from 0: varies glitch slices and similar details. */
  readonly ordinal: number;
}

export interface ScheduleRequest {
  readonly segments: readonly TimelineSegment[];
  readonly durationMs: number;
  readonly rate: FrameRate;
  readonly mode: TransitionMode;
}

/** Output ms of the hard cuts: where a kept segment does not continue the one before it. */
export function hardCutsMs(segments: readonly TimelineSegment[]): number[] {
  return segments.flatMap((segment, i) => {
    const before = segments[i - 1];
    return before !== undefined && segment.sourceStartMs !== before.sourceEndMs
      ? [segment.outputStartMs]
      : [];
  });
}

/**
 * The cuts that get a transition: hard cuts at least MIN_GAP_MS apart, clear of the reel's
 * first and last EDGE_MS. Deterministic: the same timeline and mode give the same schedule.
 */
export function scheduleTransitions(req: ScheduleRequest): ScheduledTransition[] {
  const { mode } = req;
  if (mode === 'none') return [];
  const halfFrames = Math.max(2, Math.round((HALF_MS * req.rate.num) / (1000 * req.rate.den)));
  const chosen: number[] = [];
  for (const atMs of hardCutsMs(req.segments)) {
    const last = chosen.at(-1);
    const inside = atMs >= EDGE_MS && atMs <= req.durationMs - EDGE_MS;
    if (inside && (last === undefined || atMs - last >= MIN_GAP_MS)) chosen.push(atMs);
  }
  return chosen.map((atMs, ordinal) => ({
    kind: mode === 'auto' ? (AUTO_KINDS[ordinal % AUTO_KINDS.length] ?? 'blur') : mode,
    cutFrame: firstFrameAtOrAfter(req.rate, atMs),
    halfFrames,
    ordinal,
  }));
}

/** A transition on one frame: `phase` runs from −1 (its first frame) through 0 (the cut) to 1. */
export interface ActiveTransition {
  readonly transition: ScheduledTransition;
  readonly phase: number;
}

/** The transition drawing on output frame `index`, if any. */
export function transitionAt(
  schedule: readonly ScheduledTransition[],
  index: number,
): ActiveTransition | undefined {
  for (const transition of schedule) {
    const offset = index - transition.cutFrame;
    if (offset >= -transition.halfFrames && offset < transition.halfFrames) {
      return { transition, phase: (offset + 0.5) / transition.halfFrames };
    }
  }
  return undefined;
}
