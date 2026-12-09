import type { RenderReport, TimeRange } from '@reelsmith/schema';
import { cueFrameAt, planCue, type Cue } from './cue-timing.js';
import type { CueMarkers } from './lottie-markers.js';

/**
 * One cue group (e.g. Billboard's featured words) shows one cue at a time. Cues run in the
 * order their words are spoken; when the next cue's entrance starts, the current one is cut.
 */
export interface CueRequest {
  readonly id: string;
  /** The slot the cue came from, e.g. 'featured' (reported in RenderReport.cueEvents). */
  readonly slot: string;
  /** Output-time range of the anchored words (from resolveAnchor). */
  readonly anchor: TimeRange;
  /**
   * An opening cue (the hook card) starts settled at `anchor.startMs`, skipping its entrance
   * (cue-timing.ts); the hold ends at `anchor.endMs`, then `out` plays, cut by the reel's end.
   */
  readonly opening?: boolean;
}

export interface ScheduledCue extends Cue {
  readonly id: string;
  readonly slot: string;
  readonly visibleFromMs: number;
  readonly visibleToMs: number;
}

export interface ScheduleOptions {
  readonly markers: CueMarkers;
  readonly durationMs: number;
}

export function scheduleCues(
  requests: readonly CueRequest[],
  options: ScheduleOptions,
): ScheduledCue[] {
  const cues = [...requests]
    .sort((a, b) => a.anchor.startMs - b.anchor.startMs)
    .map((request) => ({
      request,
      cue: planCue(options.markers, request.anchor, { opening: request.opening === true }),
    }));
  return cues.map(({ request, cue }, index) => {
    const nextStartMs = cues[index + 1]?.cue.startMs ?? Infinity;
    return {
      ...cue,
      id: request.id,
      slot: request.slot,
      visibleFromMs: cue.startMs,
      visibleToMs: Math.min(cue.endMs, nextStartMs, options.durationMs),
    };
  });
}

export interface ActiveCue {
  readonly cue: ScheduledCue;
  readonly frame: number;
}

export function cueAt(schedule: readonly ScheduledCue[], atMs: number): ActiveCue | undefined {
  const cue = schedule.find((item) => item.visibleFromMs <= atMs && atMs < item.visibleToMs);
  if (cue === undefined) return undefined;
  const frame = cueFrameAt(cue, atMs);
  return frame === undefined ? undefined : { cue, frame };
}

type CueEvent = RenderReport['cueEvents'][number];

/** Cues that were on screen, in whole output ms, for RenderReport.cueEvents. */
export function cueEvents(schedule: readonly ScheduledCue[]): CueEvent[] {
  return schedule
    .filter((cue) => cue.visibleToMs > cue.visibleFromMs)
    .map((cue) => ({
      slot: cue.slot,
      id: cue.id,
      startMs: Math.round(cue.visibleFromMs),
      endMs: Math.round(cue.visibleToMs),
    }));
}

/**
 * The events with the parts inside `hidden` ranges taken out (a split screen covers a cue, a
 * hook card hides the captions): an event is trimmed, split in two, or dropped when it is
 * hidden throughout.
 */
export function withoutHidden<E extends TimeRange>(
  events: readonly E[],
  hidden: readonly TimeRange[],
): E[] {
  return hidden.reduce<E[]>(
    (kept, range) =>
      kept.flatMap((event) => {
        if (event.endMs <= range.startMs || event.startMs >= range.endMs) return [event];
        const before = { ...event, endMs: Math.round(range.startMs) };
        const after = { ...event, startMs: Math.round(range.endMs) };
        return [before, after].filter((part) => part.endMs > part.startMs);
      }),
    [...events],
  );
}
