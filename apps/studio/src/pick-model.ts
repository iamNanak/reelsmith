// When a source is too long for one reel, and how the "Pick a moment" screen names it (pure).
import type { Analysis } from '@reelsmith/schema';

/**
 * The longest source a whole-video plan may use. Mirrors MAX_CLIP_MS in @reelsmith/analyze
 * (plan_edit refuses longer sources with SOURCE_TOO_LONG); the studio does not depend on analyze.
 */
export const LONG_SOURCE_MS = 180_000;

/** True when the person has to pick a moment (find_clips → clip_to_plan) instead of a plan. */
export function needsPicking(analysis: Analysis): boolean {
  return analysis.media.durationMs > LONG_SOURCE_MS;
}

const two = (n: number) => String(n).padStart(2, '0');

function clock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${String(hours)}:${two(minutes)}:${two(seconds)}`;
  return `${String(minutes)}:${two(seconds)}`;
}

/** "My talk.mp4 · 42:07": the file name and its length. */
export function sourceSummary(analysis: Analysis): string {
  const name = analysis.media.path.split(/[\\/]/).pop() ?? analysis.media.path;
  return `${name} · ${clock(analysis.media.durationMs)}`;
}
