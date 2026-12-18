/**
 * Music beat snap (#32): a visual's entrance and its actions land on the music. Beats come from
 * mcp in output ms, sorted, only for catalogue music with a clear beat; none means no snap.
 */

/** How far a moment may move to land on a beat, either way; mcp's BEAT_WINDOW_MS. */
const BEAT_SNAP_MS = 120;

/** The beat nearest `ms` within the window, or undefined. `beats` must be sorted. */
function nearestWithin(ms: number, beats: readonly number[]): number | undefined {
  let nearest: number | undefined;
  for (const beat of beats) {
    if (nearest === undefined || Math.abs(beat - ms) < Math.abs(nearest - ms)) nearest = beat;
    if (beat > ms) break;
  }
  return nearest !== undefined && Math.abs(nearest - ms) <= BEAT_SNAP_MS ? nearest : undefined;
}

/**
 * Midpoints of neighbouring beats one usual beat apart (within 5 %): the eighth notes. Where a
 * looped track starts over the gap is not the beat's, and its midpoint is not on the music.
 */
function halfBeats(beats: readonly number[]): number[] {
  const gaps = beats.slice(1).map((beat, i) => beat - (beats[i] ?? beat));
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
  const halves: number[] = [];
  gaps.forEach((gap, i) => {
    if (Math.abs(gap - usual) <= usual * 0.05) halves.push((beats[i] ?? 0) + gap / 2);
  });
  return halves;
}

/**
 * `ms` on the nearest beat within BEAT_SNAP_MS; with none in reach, on the nearest eighth note
 * within it (mcp's onBeat rule); else unchanged. Without beats it is always `ms`.
 */
export function snapToBeats(ms: number, beats: readonly number[] | undefined): number {
  if (beats === undefined || beats.length === 0) return ms;
  return nearestWithin(ms, beats) ?? nearestWithin(ms, halfBeats(beats)) ?? ms;
}
