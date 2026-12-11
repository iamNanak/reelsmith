import type { Timeline } from '@reelsmith/schema';
import type { MusicFit } from './music-chain.js';

/** The beat facts of a processed catalogue track (`index.json`). */
export interface TrackBeat {
  readonly bpm: number;
  /** First beat from the start of the processed file, under one beat long. */
  readonly firstBeatMs: number;
  /** Length of the processed file; a looped track starts over here. */
  readonly durationMs: number;
}

export interface PlacedMusic {
  readonly track: TrackBeat;
  /** The plan's `audio.music.fit`: `loop` repeats the track, `trim` lets it end. */
  readonly fit: MusicFit;
  /** Reel length (the timeline's `durationMs`): no beat at or after it. */
  readonly reelMs: number;
}

/** Beat times inside one pass of the track, in ms from its start, under `untilMs`. */
function passBeats(track: TrackBeat, untilMs: number): number[] {
  const periodMs = 60_000 / track.bpm;
  const beats: number[] = [];
  for (let k = 0; ; k += 1) {
    const at = track.firstBeatMs + k * periodMs;
    if (at >= untilMs) return beats;
    beats.push(Math.round(at));
  }
}

/**
 * Output times of the music's beats: the bed starts at output 0 (`buildMusicChain`), a looped
 * track restarts its own grid at each repeat, a trimmed one has no beats after it ends.
 */
export function musicBeatTimes(music: PlacedMusic): number[] {
  const { track, reelMs } = music;
  if (!(track.bpm > 0) || !(track.durationMs > 0) || reelMs <= 0) return [];
  const once = passBeats(track, Math.min(track.durationMs, reelMs));
  if (music.fit === 'trim') return once;
  const beats: number[] = [...once];
  for (let start = track.durationMs; start < reelMs; start += track.durationMs) {
    beats.push(
      ...passBeats(track, Math.min(track.durationMs, reelMs - start)).map((b) => b + start),
    );
  }
  return beats;
}

/** Under this comb strength a track has no clear grid (`scripts/measure-beats.ts`). */
export const CLEAR_BEAT_STRENGTH = 1.3;

/** Whether accents may snap to the track's beats: its grid was measured and is clear. */
export function hasClearBeat(track: { readonly beatStrength?: number | undefined }): boolean {
  return track.beatStrength !== undefined && track.beatStrength >= CLEAR_BEAT_STRENGTH;
}

/** A beat in output time and the source time it shows (what plan accents are written in). */
export interface PlanBeat {
  readonly outputMs: number;
  readonly sourceMs: number;
}

/** Beats placed on the plan's timeline; each maps back to the source moment on screen then. */
export function planMusicBeats(timeline: Timeline, music: Omit<PlacedMusic, 'reelMs'>): PlanBeat[] {
  const outputs = musicBeatTimes({ ...music, reelMs: timeline.durationMs });
  return outputs.flatMap((outputMs) => {
    const segment = timeline.segments.find((s) => {
      const end = s.outputStartMs + s.sourceEndMs - s.sourceStartMs;
      return outputMs >= s.outputStartMs && outputMs < end;
    });
    if (segment === undefined) return [];
    return [{ outputMs, sourceMs: segment.sourceStartMs + outputMs - segment.outputStartMs }];
  });
}

/** The nearest beat within `windowMs` of `ms`, else `ms` unchanged. `beats` must be sorted. */
export function snapToBeat(ms: number, beats: readonly number[], windowMs = 120): number {
  let nearest: number | undefined;
  for (const beat of beats) {
    if (nearest === undefined || Math.abs(beat - ms) < Math.abs(nearest - ms)) nearest = beat;
    if (beat > ms) break;
  }
  return nearest !== undefined && Math.abs(nearest - ms) <= windowMs ? nearest : ms;
}
