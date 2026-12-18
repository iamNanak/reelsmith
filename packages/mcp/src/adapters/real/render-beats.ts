import type { MusicLibrary } from '@reelsmith/encode';
import { buildTimeline, type Analysis, type EditPlan } from '@reelsmith/schema';
import type { BeatTrack } from '../../domain/auto-motion-beats.js';
import { visualBeatsMs } from '../../domain/visual-beats.js';

/** The catalogue's beat facts; an unreadable index has none (render reports it itself). */
function beatTracks(music: Pick<MusicLibrary, 'list'>): BeatTrack[] {
  const listed = music.list();
  if (!listed.ok) return [];
  return listed.value.map(({ track }) => ({
    id: track.id,
    bpm: track.bpm,
    firstBeatMs: track.firstBeatMs,
    durationMs: track.durationMs,
    ...(track.beatStrength === undefined ? {} : { beatStrength: track.beatStrength }),
  }));
}

/**
 * render's `beatsMs` for one request: the plan's music beats in output ms, or nothing without
 * music or with an unclear beat. The reel, its draft windows and the project overlay all call
 * this, so they land visuals on the same beats.
 */
export function renderBeats(
  music: Pick<MusicLibrary, 'list'> | undefined,
  req: { readonly plan: EditPlan; readonly analysis: Analysis },
): { beatsMs?: readonly number[] } {
  if (music === undefined || req.plan.audio.music === undefined) return {};
  const timeline = buildTimeline(req.plan, req.analysis);
  const beatsMs = visualBeatsMs(req.plan, timeline, beatTracks(music));
  return beatsMs === undefined ? {} : { beatsMs };
}
