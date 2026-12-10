import { hasClearBeat, planMusicBeats, snapToBeat } from '@reelsmith/encode';
import type { EditPlan, Timeline } from '@reelsmith/schema';

/** How far an accent may move to land on a beat; never further off its word than this. */
export const BEAT_WINDOW_MS = 120;

/** The music facts the pass needs (list_assets' music tracks). */
export interface BeatTrack {
  readonly id: string;
  readonly bpm: number;
  readonly firstBeatMs: number;
  readonly durationMs: number;
  readonly beatStrength?: number;
}

/** Why accents did or did not snap, said in revise's description. */
export type BeatSnap = 'on-beat' | 'no-music' | 'unclear-beat';

export interface BeatGrid {
  readonly snap: BeatSnap;
  /** SOURCE ms of every beat the reel plays, sorted; empty unless `snap` is on-beat. */
  readonly beats: readonly number[];
}

/**
 * The plan's music beats in source time, when the plan has catalogue music with a clear grid.
 * A track with a weak grid (lofi-again, unsolved-investigation) gives no beats: its bpm is a
 * guess, and snapping to a guess would pull accents off their words for nothing.
 */
export function beatGrid(
  plan: EditPlan,
  timeline: Timeline,
  tracks: readonly BeatTrack[],
): BeatGrid {
  const music = plan.audio.music;
  const track = tracks.find((t) => t.id === music?.trackId);
  if (music === undefined || track === undefined) return { snap: 'no-music', beats: [] };
  if (!hasClearBeat(track)) return { snap: 'unclear-beat', beats: [] };
  const beats = planMusicBeats(timeline, { track, fit: music.fit }).map((b) => b.sourceMs);
  return { snap: 'on-beat', beats: beats.sort((a, b) => a - b) };
}

/** `ms` on the nearest beat within the window, else unchanged. */
export function onBeat(ms: number, grid: BeatGrid): number {
  return grid.beats.length === 0 ? ms : snapToBeat(ms, grid.beats, BEAT_WINDOW_MS);
}
