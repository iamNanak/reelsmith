/**
 * Finds hard cuts in a reel from FFmpeg's per-frame scene scores (0 = same picture as the
 * previous frame, 1 = completely different). A frame is a cut when its score is a local peak
 * and is either clearly high on its own, or several times the scores around it. The second rule
 * catches jump cuts in talking-head reels, where the background barely changes.
 */
import { median } from './stats.js';

export interface SceneScore {
  /** Frame time from the start of the reel, in ms. */
  readonly atMs: number;
  readonly score: number;
}

export interface CutDetectOptions {
  /** A peak at or above this is always a cut. */
  readonly hardThreshold: number;
  /** A peak below this is never a cut. */
  readonly softThreshold: number;
  /** Between the two thresholds, a peak must be this many times the local median score. */
  readonly contrast: number;
  /** Frames on each side used for the local median. */
  readonly windowFrames: number;
  /** Two cuts closer than this are one cut (the stronger is kept). */
  readonly minGapMs: number;
}

export const DEFAULT_CUT_DETECT: CutDetectOptions = {
  hardThreshold: 0.3,
  softThreshold: 0.04,
  contrast: 4,
  windowFrames: 8,
  minGapMs: 300,
};

const PEAK_RADIUS = 2;

function scoreAt(scores: readonly SceneScore[], index: number): number {
  return scores[index]?.score ?? 0;
}

function isLocalPeak(scores: readonly SceneScore[], index: number): boolean {
  const own = scoreAt(scores, index);
  const from = Math.max(0, index - PEAK_RADIUS);
  const to = Math.min(scores.length - 1, index + PEAK_RADIUS);
  for (let other = from; other <= to; other += 1) {
    if (other !== index && scoreAt(scores, other) > own) return false;
  }
  return true;
}

function localMedian(scores: readonly SceneScore[], index: number, radius: number): number {
  const around: number[] = [];
  const from = Math.max(0, index - radius);
  const to = Math.min(scores.length - 1, index + radius);
  for (let other = from; other <= to; other += 1) {
    if (other !== index) around.push(scoreAt(scores, other));
  }
  return median(around) ?? 0;
}

function isCut(scores: readonly SceneScore[], index: number, options: CutDetectOptions): boolean {
  const own = scoreAt(scores, index);
  if (own < options.softThreshold || !isLocalPeak(scores, index)) return false;
  if (own >= options.hardThreshold) return true;
  return own >= options.contrast * localMedian(scores, index, options.windowFrames);
}

function mergeClose(cuts: readonly SceneScore[], minGapMs: number): SceneScore[] {
  const kept: SceneScore[] = [];
  for (const cut of cuts) {
    const last = kept.at(-1);
    if (last === undefined || cut.atMs - last.atMs >= minGapMs) {
      kept.push(cut);
    } else if (cut.score > last.score) {
      kept[kept.length - 1] = cut;
    }
  }
  return kept;
}

/** Cut times in ms, ascending. The first frame is never a cut. */
export function detectCuts(
  scores: readonly SceneScore[],
  options: CutDetectOptions = DEFAULT_CUT_DETECT,
): number[] {
  const ordered = [...scores].sort((a, b) => a.atMs - b.atMs);
  const peaks = ordered.filter((_, index) => index > 0 && isCut(ordered, index, options));
  return mergeClose(peaks, options.minGapMs).map((cut) => cut.atMs);
}
