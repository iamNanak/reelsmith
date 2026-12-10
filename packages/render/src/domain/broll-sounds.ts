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

/** `base` as is, else with -2, -3... added (the whole id stays within 40 characters). */
function uniqueId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = `-${String(n)}`;
    const id = `${base.slice(0, ID_MAX - suffix.length)}${suffix}`;
    if (!taken.has(id)) return id;
  }
}

export interface IndexedSound {
  readonly sfx: Sfx;
  /** Position of the B-roll in the plan's `broll` list. */
  readonly index: number;
}

/**
 * One entry sound per scheduled B-roll, as plan-style SFX (decision 0014): placed at the entry
 * minus the transition's lead, then mapped to source time like every SFX. Without `soundIds`
 * every name counts as installed (plan checks do not know the library). Ids never repeat:
 * a clash with `takenIds` (the plan's own SFX ids) or an earlier B-roll sound gets -2, -3...
 */
export function brollEntrySoundsIndexed(input: {
  scheduled: readonly ScheduledBroll[];
  timeline: Timeline;
  soundIds?: readonly string[];
  takenIds?: readonly string[];
}): IndexedSound[] {
  const taken = new Set(input.takenIds ?? []);
  return input.scheduled.flatMap((entry) => {
    const trackId = trackFor(entry, input.soundIds);
    if (trackId === undefined) return [];
    const atMs = sourceMsAt(input.timeline, Math.max(0, entry.startMs - entry.entry.leadMs));
    if (atMs === undefined) return [];
    const id = uniqueId(`broll-${entry.item.id}`.slice(0, ID_MAX), taken);
    taken.add(id);
    return [{ sfx: { id, trackId, atMs, gainDb: entry.entry.gainDb }, index: entry.index }];
  });
}

export function brollEntrySounds(input: Parameters<typeof brollEntrySoundsIndexed>[0]): Sfx[] {
  return brollEntrySoundsIndexed(input).map((sound) => sound.sfx);
}
