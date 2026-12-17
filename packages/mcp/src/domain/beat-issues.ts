import {
  buildTimeline,
  toOutputMs,
  type Analysis,
  type EditPlan,
  type PlanIssue,
} from '@reelsmith/schema';
import { BEAT_WINDOW_MS, beatGrid, type BeatTrack } from './auto-motion-beats.js';
import { seconds, warn } from './limit-kit.js';

const LISTED = 3;

export interface BeatIssueInput {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly tracks: readonly BeatTrack[];
}

function nearest(ms: number, beats: readonly number[]): number | undefined {
  return beats.reduce<number | undefined>(
    (best, beat) => (best === undefined || Math.abs(beat - ms) < Math.abs(best - ms) ? beat : best),
    undefined,
  );
}

/**
 * One warning when most cuts (two thirds, rounded up) miss the music's beat by more than the
 * snap window. Silent without music, with an unclear beat, or without cuts.
 */
export function beatIssues(input: BeatIssueInput): PlanIssue[] {
  const timeline = buildTimeline(input.plan, input.analysis);
  const grid = beatGrid(input.plan, timeline, input.tracks);
  if (grid.snap !== 'on-beat') return [];
  const beats = grid.beats.flatMap((b) => toOutputMs(timeline, b) ?? []);
  const cuts = timeline.segments.slice(1).map((s) => s.outputStartMs);
  const off = cuts.flatMap((cut) => {
    const beat = nearest(cut, beats);
    return beat !== undefined && Math.abs(beat - cut) > BEAT_WINDOW_MS ? [{ cut, beat }] : [];
  });
  const first = off[0];
  if (first === undefined || off.length < Math.ceil((cuts.length * 2) / 3)) return [];
  const times = off.slice(0, LISTED).map((o) => seconds(o.cut));
  const more = off.length > LISTED ? ' and more' : '';
  return [
    warn(
      { code: 'CUT_OFF_BEAT', path: 'cuts' },
      `${String(off.length)} ${off.length === 1 ? 'cut falls' : 'cuts fall'} off the music's beat, at ${times.join(', ')}${more}.`,
      `The nearest beat to the first is at ${seconds(first.beat)}; move the cut onto the beat if the words allow, or leave it.`,
    ),
  ];
}
