import { z } from 'zod';
import { engineError, type EngineError } from './engine-error.js';
import { err, ok, type Result } from './result.js';

/**
 * An exact frame rate as a fraction, e.g. 30000/1001 for 29.97 fps. Masks, render and encode
 * all use the same fraction so every stage puts frames at exactly the same times.
 */
export const FrameRateSchema = z.strictObject({
  num: z.number().int().positive(),
  den: z.number().int().positive(),
});

export type FrameRate = z.infer<typeof FrameRateSchema>;

/** Facts ffprobe reports about a video stream's timing. */
export interface FrameRateFacts {
  readonly avgFrameRate?: { num: number; den: number };
  readonly rFrameRate?: { num: number; den: number };
  readonly frameCount?: number;
  readonly durationMs: number;
}

const STANDARD_RATES: readonly FrameRate[] = [
  { num: 24000, den: 1001 },
  { num: 24, den: 1 },
  { num: 25, den: 1 },
  { num: 30000, den: 1001 },
  { num: 30, den: 1 },
  { num: 50, den: 1 },
  { num: 60000, den: 1001 },
  { num: 60, den: 1 },
];

/** Within this share of a standard rate, snap to it (359/12 = 29.92 → 29.97). */
const SNAP_TOLERANCE = 0.01;
const MIN_FPS = 1;
const MAX_FPS = 120;

export function frameRateToFps(rate: { num: number; den: number }): number {
  return rate.den === 0 ? 0 : rate.num / rate.den;
}

function isPlausible(rate: { num: number; den: number } | undefined): rate is FrameRate {
  if (rate === undefined) {
    return false;
  }
  const fps = frameRateToFps(rate);
  return Number.isFinite(fps) && fps >= MIN_FPS && fps <= MAX_FPS;
}

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

function snap(fps: number): FrameRate {
  let best: FrameRate | undefined;
  let bestShare = SNAP_TOLERANCE;
  for (const rate of STANDARD_RATES) {
    const share = Math.abs(fps - frameRateToFps(rate)) / frameRateToFps(rate);
    if (share <= bestShare) {
      best = rate;
      bestShare = share;
    }
  }
  if (best !== undefined) {
    return best;
  }
  const num = Math.round(fps * 1000);
  const divisor = greatestCommonDivisor(num, 1000);
  return { num: num / divisor, den: 1000 / divisor };
}

/**
 * Picks the one frame rate every stage will use. Prefers the average rate (right for phone
 * clips with variable frame rate), then r_frame_rate, then frame count over duration, and
 * snaps to a standard rate when close.
 */
export function chooseFrameRate(facts: FrameRateFacts): Result<FrameRate, EngineError> {
  const counted =
    facts.frameCount !== undefined && facts.durationMs > 0
      ? { num: facts.frameCount * 1000, den: facts.durationMs }
      : undefined;
  const candidate = [facts.avgFrameRate, facts.rFrameRate, counted].find(isPlausible);
  if (candidate === undefined) {
    return err(
      engineError(
        'FRAME_RATE_UNKNOWN',
        'Could not work out the clip frame rate.',
        'Re-export the clip at a standard frame rate (30 or 60 fps) and analyze it again.',
      ),
    );
  }
  return ok(snap(frameRateToFps(candidate)));
}
