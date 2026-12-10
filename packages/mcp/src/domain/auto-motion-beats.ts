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
  /** SOURCE ms of the eighth notes between beats in one piece of the reel, sorted. */
  readonly halves: readonly number[];
}

const NONE = { beats: [], halves: [] } as const;

/**
 * Midpoints of neighbouring beats, only where no cut falls between them: across a cut the
 * source gap is not the beat's, and its midpoint is not on the music.
 */
function halfBeats(beats: readonly number[]): number[] {
  const gaps = beats.slice(1).map((b, i) => b - (beats[i] ?? b));
  const beat = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
  const halves: number[] = [];
  gaps.forEach((gap, i) => {
    if (Math.abs(gap - beat) <= beat * 0.05) halves.push((beats[i] ?? 0) + gap / 2);
  });
  return halves;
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
  if (music === undefined || track === undefined) return { snap: 'no-music', ...NONE };
  if (!hasClearBeat(track)) return { snap: 'unclear-beat', ...NONE };
  const beats = planMusicBeats(timeline, { track, fit: music.fit }).map((b) => b.sourceMs);
  beats.sort((a, b) => a - b);
  return { snap: 'on-beat', beats, halves: halfBeats(beats) };
}

/**
 * `ms` on the nearest beat within the window; with none in reach, on the nearest eighth note
 * within it (a 600 ms beat reaches 40 % of moments, with its halves 80 %); else unchanged.
 */
export function onBeat(ms: number, grid: BeatGrid): number {
  const beat = snapToBeat(ms, grid.beats, BEAT_WINDOW_MS);
  return beat !== ms || grid.beats.includes(ms)
    ? beat
    : snapToBeat(ms, grid.halves, BEAT_WINDOW_MS);
}
