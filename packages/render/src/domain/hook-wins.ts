import type { PlanIssue, TimeRange } from '@reelsmith/schema';
import type { CueRequest, ScheduledCue } from './cue-schedule.js';
import type { CueMarkers } from './lottie-markers.js';

/**
 * The hook card wins the opening seconds (decision 0013): a featured cue or a split screen that
 * would show while the hook is on starts after the hook ends instead, with a warning; other
 * visuals only get a warning (the hook draws above them). Pure: times in output ms.
 *
 * "The hook's end" is when the card is last on screen: the end of its exit, cut by the reel.
 */
export interface CuesAfterHook<R extends CueRequest> {
  /** Every request still shown, in the given order: untouched or moved. */
  readonly requests: R[];
  /** Ids whose entrance now starts when the hook ends. */
  readonly moved: string[];
  /** Ids with no hold left after the hook (their words end before it could settle). */
  readonly dropped: string[];
}

/**
 * The last whole output ms the hook card is on screen, from its scheduled cue(s); undefined
 * when there is none or it never shows.
 */
export function hookEndMs(hookCues: readonly ScheduledCue[]): number | undefined {
  const ends = hookCues
    .filter((cue) => cue.visibleToMs > cue.visibleFromMs)
    .map((cue) => cue.visibleToMs);
  return ends.length === 0 ? undefined : Math.ceil(Math.max(...ends));
}

function inMs(markers: CueMarkers): number {
  return (markers.in.durationFrames * 1000) / markers.fps;
}

/**
 * Cues of one group (one Lottie, so one entrance length) whose entrance would start before
 * `endMs`: the entrance now starts at `endMs` and the hold keeps its anchor end. A cue whose
 * hold would then be empty is dropped. Cues clear of the hook are returned unchanged, so a
 * reel without a hook schedules exactly as before.
 */
export function delayCuesAfterHook<R extends CueRequest>(
  requests: readonly R[],
  options: { markers: CueMarkers; endMs: number },
): CuesAfterHook<R> {
  const entrance = inMs(options.markers);
  const result: CuesAfterHook<R> = { requests: [], moved: [], dropped: [] };
  for (const request of requests) {
    const startMs = Math.max(0, request.anchor.startMs - entrance);
    if (request.opening === true || startMs >= options.endMs) {
      result.requests.push(request);
      continue;
    }
    const anchorStartMs = Math.max(request.anchor.startMs, options.endMs + entrance);
    if (anchorStartMs >= request.anchor.endMs) {
      result.dropped.push(request.id);
      continue;
    }
    result.moved.push(request.id);
    result.requests.push({ ...request, anchor: { ...request.anchor, startMs: anchorStartMs } });
  }
  return result;
}

/**
 * A split screen's window once the hook is over: unchanged when it starts after `endMs`,
 * starting at `endMs` when it overlaps, undefined when it ends before the hook does.
 */
export function windowAfterHook(window: TimeRange, endMs: number): TimeRange | undefined {
  if (window.startMs >= endMs) return window;
  if (window.endMs <= endMs) return undefined;
  return { ...window, startMs: endMs };
}

/**
 * Visual layouts that cut the footage on their words, so the hook holds them back until it ends
 * (viz's cutsHard, which viz does not export: keep the two lists equal).
 */
export const HELD_FOR_HOOK: readonly string[] = ['split', 'face-circle'];

/** True when `window` shows while the hook card (0 ms to `endMs`) is on. */
export function overlapsHook(window: TimeRange, endMs: number): boolean {
  return window.startMs < endMs && window.endMs > 0;
}

function names(ids: readonly string[]): string {
  return ids.join(', ');
}

/** HOOK_OVERLAPS_CUE for one slot: which cues moved after the hook and which were dropped. */
export function hookOverlapsCue(
  slot: string,
  overlap: { endMs: number; moved: readonly string[]; dropped: readonly string[] },
): PlanIssue | undefined {
  const { endMs, moved, dropped } = overlap;
  if (moved.length === 0 && dropped.length === 0) return undefined;
  const parts: string[] = [];
  const one = (ids: readonly string[], single: string, many: string) =>
    `${ids.length === 1 ? 'cue' : 'cues'} ${names(ids)} ${ids.length === 1 ? single : many}`;
  if (moved.length > 0) parts.push(one(moved, 'starts after it', 'start after it'));
  if (dropped.length > 0) {
    parts.push(
      one(dropped, 'is not shown (its words end first)', 'are not shown (their words end first)'),
    );
  }
  return {
    severity: 'warning',
    code: 'HOOK_OVERLAPS_CUE',
    path: `style.slots.${slot}`,
    message: `The hook card is on until ${String(endMs)} ms, so ${parts.join('; ')}.`,
    hint: 'Anchor these cues to words spoken after the hook, or end the hook earlier (untilWord).',
  };
}

/** HOOK_OVERLAPS_SPLIT or HOOK_OVERLAPS_VISUAL for one visual in the hook time. */
export function hookOverlapsVisual(
  visual: { id: string; split: boolean; path: string; layout?: string },
  overlap: { endMs: number; window: TimeRange },
): PlanIssue {
  const { endMs, window } = overlap;
  const until = `The hook card is on until ${String(endMs)} ms`;
  if (!visual.split) {
    return {
      severity: 'warning',
      code: 'HOOK_OVERLAPS_VISUAL',
      path: visual.path,
      message: `${until} and visual "${visual.id}" starts at ${String(Math.round(window.startMs))} ms; the hook card is drawn above it.`,
      hint: 'Anchor the visual to words spoken after the hook, or end the hook earlier.',
    };
  }
  const after = windowAfterHook(window, endMs);
  const fate =
    after === undefined
      ? 'it is not shown (its words end before the hook)'
      : 'it starts after the hook ends';
  return {
    severity: 'warning',
    code: 'HOOK_OVERLAPS_SPLIT',
    path: visual.path,
    message: `${until}, which wins the opening, so ${visual.layout === 'face-circle' ? 'face-circle' : 'split screen'} "${visual.id}" ${fate}.`,
    hint: 'Anchor the split to words spoken after the hook, or end the hook earlier (untilWord).',
  };
}
