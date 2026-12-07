/** Cut pace across reels: cuts per minute and the median shot length. Pure. */
import { median, roundTo } from './stats.js';

export interface ReelCuts {
  readonly durationMs: number;
  /** Cut times in ms from the start of the reel. */
  readonly cutsMs: readonly number[];
}

export interface CutPace {
  readonly perMinute: number;
  readonly medianShotMs: number;
}

/** Lengths of the shots between the reel's start, its cuts and its end. */
export function shotLengths(reel: ReelCuts): number[] {
  const inside = reel.cutsMs.filter((at) => at > 0 && at < reel.durationMs);
  const bounds = [0, ...[...inside].sort((a, b) => a - b), reel.durationMs];
  const lengths: number[] = [];
  for (let index = 1; index < bounds.length; index += 1) {
    lengths.push((bounds[index] ?? 0) - (bounds[index - 1] ?? 0));
  }
  return lengths.filter((length) => length > 0);
}

/** Cuts per minute over the total running time; median of every shot of every reel. */
export function summarisePace(reels: readonly ReelCuts[]): CutPace {
  const totalMs = reels.reduce((sum, reel) => sum + reel.durationMs, 0);
  const totalCuts = reels.reduce((sum, reel) => sum + Math.max(0, shotLengths(reel).length - 1), 0);
  const perMinute = totalMs > 0 ? (totalCuts * 60_000) / totalMs : 0;
  const shots = reels.flatMap((reel) => shotLengths(reel));
  return {
    perMinute: roundTo(perMinute, 2),
    medianShotMs: Math.round(median(shots) ?? 0),
  };
}
