/**
 * Music beat snap (#32): a visual's entrance and its actions land on the music. Beats come from
 * mcp in output ms, sorted, only for catalogue music with a clear beat; none means no snap.
 * Whole beats only: a moment with no beat within the window stays on its word.
 */

/** How far a moment may move to land on a beat, either way; mcp's BEAT_WINDOW_MS. */
const BEAT_SNAP_MS = 120;

/**
 * `ms` on the nearest beat within 120 ms, else unchanged; without beats it is always `ms`.
 * The same rule as encode's `snapToBeat` (music-beats.ts) with mcp's BEAT_WINDOW_MS (120):
 * viz depends only on schema, so it keeps its own copy; change them together.
 */
export function snapToBeats(ms: number, beats: readonly number[] | undefined): number {
  let nearest: number | undefined;
  for (const beat of beats ?? []) {
    if (nearest === undefined || Math.abs(beat - ms) < Math.abs(nearest - ms)) nearest = beat;
    if (beat > ms) break;
  }
  return nearest !== undefined && Math.abs(nearest - ms) <= BEAT_SNAP_MS ? nearest : ms;
}
