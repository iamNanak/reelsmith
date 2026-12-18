import { hasClearBeat, planMusicBeats } from '@reelsmith/encode';
import type { EditPlan, Timeline } from '@reelsmith/schema';
import type { BeatTrack } from './auto-motion-beats.js';

/**
 * Output ms of the plan's music beats, sorted, for render's data visuals to land on (#32):
 * the same beats beatGrid finds, on the reel's output clock (where the music plays and where
 * viz times visuals). Undefined without catalogue music, or for a track with an unclear beat:
 * snapping to a guessed grid would pull visuals off their words for nothing.
 */
export function visualBeatsMs(
  plan: EditPlan,
  timeline: Timeline,
  tracks: readonly BeatTrack[],
): readonly number[] | undefined {
  const music = plan.audio.music;
  const track = tracks.find((t) => t.id === music?.trackId);
  if (music === undefined || track === undefined || !hasClearBeat(track)) return undefined;
  const beats = planMusicBeats(timeline, { track, fit: music.fit }).map((b) => b.outputMs);
  beats.sort((a, b) => a - b);
  return beats.length === 0 ? undefined : beats;
}
