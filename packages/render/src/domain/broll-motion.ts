import { cubicBezier } from '@reelsmith/viz';
import type { BrollMotionValues, BrollTransition } from './broll-style-types.js';

function mix(from: number, to: number, p: number): number {
  return from + (to - from) * p;
}

/** The smallest scale drawn: an undershooting easing would otherwise reach 0 or below. */
const MIN_SCALE = 0.01;

/** The eased lerp of a transition at progress 0..1 (0 = `from`, 1 = `to`). */
export function motionAt(transition: BrollTransition, progress: number): BrollMotionValues {
  const p = cubicBezier(transition.easing, progress);
  const { from, to } = transition;
  return {
    // An overshooting easing may push position and scale past the end, never opacity; scale
    // stays at least MIN_SCALE (the style parser's floor), as a picture needs a size.
    opacity: Math.min(1, Math.max(0, mix(from.opacity, to.opacity, p))),
    xPct: mix(from.xPct, to.xPct, p),
    yPct: mix(from.yPct, to.yPct, p),
    scale: Math.max(MIN_SCALE, mix(from.scale, to.scale, p)),
  };
}

export interface BrollTiming {
  readonly startMs: number;
  readonly endMs: number;
  readonly entryMs: number;
  /** 0 = no exit. */
  readonly exitMs: number;
  readonly entry: BrollTransition;
}

/** Motion values at an output time; undefined outside [startMs, endMs). The exit mirrors the entry. */
export function brollMotionAt(timing: BrollTiming, atMs: number): BrollMotionValues | undefined {
  const { startMs, endMs, entryMs, exitMs, entry } = timing;
  if (atMs < startMs || atMs >= endMs) return undefined;
  const into = entryMs > 0 ? (atMs - startMs) / entryMs : 1;
  const outOf = exitMs > 0 ? (endMs - atMs) / exitMs : 1;
  return motionAt(entry, Math.min(into, outOf, 1));
}

/** True while the picture sits at rest: inside the window and past the entry and before the exit. */
export function inHold(timing: BrollTiming, atMs: number): boolean {
  const { startMs, endMs, entryMs, exitMs } = timing;
  if (atMs < startMs || atMs >= endMs) return false;
  return atMs - startMs >= entryMs && endMs - atMs >= exitMs;
}
