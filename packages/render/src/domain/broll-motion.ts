import type { BrollMotionValues, BrollTransition } from './broll-style-types.js';

type Bezier = readonly [number, number, number, number];

function axis(a: number, b: number, t: number): number {
  const u = 1 - t;
  return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t;
}

function slope(a: number, b: number, t: number): number {
  const u = 1 - t;
  return 3 * u * u * a + 6 * u * t * (b - a) + 3 * t * t * (1 - b);
}

function solveT(points: Bezier, x: number): number {
  let t = x;
  for (let i = 0; i < 8; i += 1) {
    const error = axis(points[0], points[2], t) - x;
    if (Math.abs(error) < 1e-7) return t;
    const d = slope(points[0], points[2], t);
    if (Math.abs(d) < 1e-6) break;
    t -= error / d;
  }
  let low = 0;
  let high = 1;
  t = x;
  for (let i = 0; i < 40; i += 1) {
    const value = axis(points[0], points[2], t);
    if (Math.abs(value - x) < 1e-7) break;
    if (value < x) low = t;
    else high = t;
    t = (low + high) / 2;
  }
  return t;
}

/** CSS-style cubic-bezier easing: y for an x in 0..1 (clamped), exact at both ends. */
export function cubicBezier(points: Bezier, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return axis(points[1], points[3], solveT(points, x));
}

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
