import type { TimeRange } from '@reelsmith/schema';

/** Loudness of the source's audio: one dBFS value (RMS) per `stepMs`, from time 0. */
export interface LoudnessTrack {
  readonly stepMs: number;
  readonly db: readonly number[];
}

const SILENT_DB = -90;

/** Mean power over the steps a range touches, in dBFS; undefined when the track misses it. */
export function loudnessOf(track: LoudnessTrack, range: TimeRange): number | undefined {
  const first = Math.max(0, Math.floor(range.startMs / track.stepMs));
  const last = Math.min(track.db.length, Math.ceil(range.endMs / track.stepMs));
  let power = 0;
  for (let i = first; i < last; i++) power += 10 ** ((track.db[i] ?? SILENT_DB) / 10);
  return last > first ? 10 * Math.log10(power / (last - first)) : undefined;
}
