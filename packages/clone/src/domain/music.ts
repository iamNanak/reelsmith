/** Music across reels: present when at least half the reels have a beat. Pure. */
import { median, roundTo } from './stats.js';
import type { TempoEstimate } from './tempo.js';

export interface MusicStyle {
  readonly present: boolean;
  readonly bpm?: number;
}

export function combineMusic(reels: readonly TempoEstimate[]): MusicStyle {
  const withBeat = reels.filter((reel) => reel.present);
  const present = withBeat.length > 0 && withBeat.length * 2 >= reels.length;
  if (!present) return { present: false };
  const bpm = median(
    withBeat.map((reel) => reel.bpm).filter((value): value is number => value !== undefined),
  );
  return bpm === undefined ? { present } : { present, bpm: roundTo(bpm, 1) };
}
