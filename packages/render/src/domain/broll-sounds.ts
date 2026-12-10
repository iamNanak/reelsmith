import type { Sfx, Timeline } from '@reelsmith/schema';
import type { ScheduledBroll } from './broll-schedule.js';

/** The style's "no sound" word, also valid as a plan item's `sound`. */
export const NO_SOUND = 'none';

/** Two sounds closer than this on the source clock are heard as one muddy hit. */
export const SOUND_STACK_MS = 300;

const ID_MAX = 40;

/**
 * Output time back to source time: the inverse of the cut mapping, through the kept segments.
 * Undefined when `outputMs` is outside every segment (past the end).
 */
export function sourceMsAt(timeline: Timeline, outputMs: number): number | undefined {
  for (const segment of timeline.segments) {
    const length = segment.sourceEndMs - segment.sourceStartMs;
    const into = outputMs - segment.outputStartMs;
    if (into >= 0 && into < length) return segment.sourceStartMs + into;
  }
  return undefined;
}

/** The sound an item uses: the plan's own when installed, else the style's; undefined for none. */
function trackFor(
  scheduled: ScheduledBroll,
  soundIds: readonly string[] | undefined,
): string | undefined {
  const known = (id: string) => soundIds === undefined || soundIds.includes(id);
  const own = scheduled.item.sound;
  if (own === NO_SOUND) return undefined;
  if (own !== undefined && known(own)) return own;
  const fallback = scheduled.entry.sound;
  return fallback === NO_SOUND || !known(fallback) ? undefined : fallback;
}

/**
 * One entry sound per scheduled B-roll, as plan-style SFX (decision 0014): placed at the entry
 * minus the transition's lead, then mapped to source time like every SFX. Without `soundIds`
 * every name counts as installed (plan checks do not know the library).
 */
export function brollEntrySounds(input: {
  scheduled: readonly ScheduledBroll[];
  timeline: Timeline;
  soundIds?: readonly string[];
}): Sfx[] {
  return input.scheduled.flatMap((entry) => {
    const trackId = trackFor(entry, input.soundIds);
    if (trackId === undefined) return [];
    const atMs = sourceMsAt(input.timeline, Math.max(0, entry.startMs - entry.entry.leadMs));
    if (atMs === undefined) return [];
    const id = `broll-${entry.item.id}`.slice(0, ID_MAX);
    return [{ id, trackId, atMs, gainDb: entry.entry.gainDb }];
  });
}
