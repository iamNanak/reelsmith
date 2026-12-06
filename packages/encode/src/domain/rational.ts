import type { FrameRate } from '@reelsmith/schema';

/** Every reel is mixed and encoded at this audio sample rate. */
export const SAMPLE_RATE = 48_000;

/**
 * Nearest frame boundary to a time in ms. Video and audio are both cut on these
 * boundaries, so they can never drift apart.
 */
export function msToFrame(ms: number, rate: FrameRate): number {
  return Math.round((ms * rate.num) / (rate.den * 1000));
}

/** Exact start time of a frame in ms (may be fractional, e.g. 33.366… at 29.97). */
export function frameToMs(frame: number, rate: FrameRate): number {
  return (frame * rate.den * 1000) / rate.num;
}

/**
 * The audio sample at which a frame starts, rounded from the ABSOLUTE frame number.
 * Rounding per absolute position (never adding rounded lengths) keeps error ≤ 0.5 sample.
 */
export function frameToSample(frame: number, rate: FrameRate, sampleRate: number): number {
  return Math.round((frame * rate.den * sampleRate) / rate.num);
}
