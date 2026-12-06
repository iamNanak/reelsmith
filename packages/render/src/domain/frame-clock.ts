import type { FrameRate } from '@reelsmith/schema';

/**
 * Exact frame times for one frame rate. Frame i starts at i × den × 1000 / num ms, computed
 * from the fraction each time (never by adding a rounded frame length), so 29.97 fps does not
 * drift over a long clip.
 */

/** Frame positions this close to a whole number are treated as exact (float noise). */
const SNAP = 1e-6;

function framePosition(rate: FrameRate, ms: number): number {
  return (ms * rate.num) / (1000 * rate.den);
}

function snapped(position: number): number | undefined {
  const nearest = Math.round(position);
  return Math.abs(position - nearest) < SNAP ? nearest : undefined;
}

export function frameDurationMs(rate: FrameRate): number {
  return (1000 * rate.den) / rate.num;
}

export function frameStartMs(rate: FrameRate, index: number): number {
  return (index * 1000 * rate.den) / rate.num;
}

/** The frame on screen at `ms` (the last frame that starts at or before it). */
export function frameIndexAtMs(rate: FrameRate, ms: number): number {
  const position = framePosition(rate, ms);
  return snapped(position) ?? Math.floor(position);
}

/** The first frame that starts at or after `ms`: an event shows here, never early, < 1 frame late. */
export function firstFrameAtOrAfter(rate: FrameRate, ms: number): number {
  const position = framePosition(rate, ms);
  return snapped(position) ?? Math.ceil(position);
}

/** How many frames start before `durationMs`. */
export function frameCountFor(rate: FrameRate, durationMs: number): number {
  return firstFrameAtOrAfter(rate, durationMs);
}
