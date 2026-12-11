// The chosen music's beats as thin marks on the Music row, in SOURCE time. Mirrors encode's
// musicBeatTimes + planMusicBeats (the bed starts at output 0; a looped track restarts its grid),
// which live in encode's Node entry and cannot load in the browser.
import type { EditPlan, Timeline } from '@reelsmith/schema';
import { h } from '../ui/dom.js';
import { msToPx } from './scale.js';

export interface BeatTrack {
  readonly id: string;
  readonly bpm: number;
  readonly firstBeatMs: number;
  readonly durationMs: number;
}

/** Output ms of every beat the reel plays. */
export function outputBeats(track: BeatTrack, req: { fit: string; reelMs: number }): number[] {
  if (!(track.bpm > 0) || !(track.durationMs > 0) || req.reelMs <= 0) return [];
  const period = 60_000 / track.bpm;
  const beats: number[] = [];
  const passes = req.fit === 'trim' ? 1 : Math.ceil(req.reelMs / track.durationMs);
  for (let pass = 0; pass < passes; pass += 1) {
    const start = pass * track.durationMs;
    const until = Math.min(track.durationMs, req.reelMs - start);
    for (let at = track.firstBeatMs; at < until; at += period) beats.push(Math.round(start + at));
  }
  return beats;
}

/** Each output beat at the source moment on screen then (beats in no segment are dropped). */
export function sourceBeats(req: {
  plan: EditPlan;
  timeline: Timeline;
  tracks: readonly BeatTrack[];
}): number[] {
  const music = req.plan.audio.music;
  const track = req.tracks.find((t) => t.id === music?.trackId);
  if (music === undefined || track === undefined) return [];
  return outputBeats(track, { fit: music.fit, reelMs: req.timeline.durationMs }).flatMap((out) => {
    const seg = req.timeline.segments.find(
      (s) => out >= s.outputStartMs && out < s.outputStartMs + s.sourceEndMs - s.sourceStartMs,
    );
    return seg === undefined ? [] : [seg.sourceStartMs + out - seg.outputStartMs];
  });
}

export function beatMarks(beats: readonly number[], pxPerMs: number): HTMLElement[] {
  return beats.map((ms) =>
    h('span', {
      class: 'tl-beat',
      style: `transform: translateX(${String(msToPx(ms, pxPerMs))}px)`,
      'aria-hidden': 'true',
    }),
  );
}
