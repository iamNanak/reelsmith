import type { Fraction } from './probe-json.js';

export interface RateFacts {
  readonly avgFrameRate?: Fraction;
  readonly rFrameRate?: Fraction;
  readonly frameCount?: number;
  readonly durationMs?: number;
}

/** Two rates closer than this share are the same rate. */
const SAME_RATE_SHARE = 0.005;

/**
 * Best guess from container metadata alone (no per-frame timestamps) whether the clip has a
 * variable frame rate. Evidence of VFR:
 * - the average and base rates disagree (podcast-two-speakers-01: 1000/1 vs 30000/1001);
 * - the average is an odd fraction, which only comes from averaging uneven frame times
 *   (talking-head-01: 359/12 from an Android phone);
 * - the frame count does not match the base rate over the duration.
 * Standard rates are n/1 or n/1001 once reduced.
 */
export function isVariableRate(facts: RateFacts): boolean {
  const { avgFrameRate: avg, rFrameRate: base } = facts;
  if (avg !== undefined && base !== undefined && !sameRate(avg, base)) {
    return true;
  }
  if (avg !== undefined && !isStandardFraction(avg)) {
    return true;
  }
  const counted = countedRate(facts);
  const reference = avg ?? base;
  return counted !== undefined && reference !== undefined && !sameRate(counted, reference);
}

function fps(rate: Fraction): number {
  return rate.num / rate.den;
}

function sameRate(a: Fraction, b: Fraction): boolean {
  return Math.abs(fps(a) - fps(b)) / fps(b) <= SAME_RATE_SHARE;
}

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

function isStandardFraction(rate: Fraction): boolean {
  const den = rate.den / greatestCommonDivisor(rate.num, rate.den);
  return den === 1 || den === 1001;
}

function countedRate({ frameCount, durationMs }: RateFacts): Fraction | undefined {
  return frameCount !== undefined && durationMs !== undefined && durationMs > 0
    ? { num: frameCount * 1000, den: durationMs }
    : undefined;
}
