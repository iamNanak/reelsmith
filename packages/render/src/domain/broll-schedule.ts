import {
  BROLL_COVERING_LAYOUTS,
  BROLL_MIN_MS,
  resolveAnchor,
  type BrollItem,
  type TimeRange,
  type Timeline,
} from '@reelsmith/schema';
import type { BrollTiming } from './broll-motion.js';
import type { BrollStyle, BrollTransition } from './broll-style-types.js';
import { windowAfterHook } from './hook-wins.js';

/** A gap this short or shorter between two B-rolls lets the first hold until the next starts. */
export const BACK_TO_BACK_MS = 250;

export interface ScheduledBroll extends BrollTiming {
  readonly item: BrollItem;
  /** Position in the plan's `broll` list. */
  readonly index: number;
  readonly transitionId: string;
  readonly delayedByHook: boolean;
}

/** The item's transition by name, else the style default; an unknown name falls back with known false. */
export function transitionFor(
  item: BrollItem,
  style: BrollStyle,
): { transition: BrollTransition; id: string; known: boolean } {
  const named = item.transition;
  if (named !== undefined && Object.hasOwn(style.transitions, named)) {
    const transition = style.transitions[named];
    if (transition !== undefined) return { transition, id: named, known: true };
  }
  const id = style.defaultTransition;
  const transition = style.transitions[id];
  if (transition === undefined) throw new Error(`defaultTransition "${id}" is not a transition`);
  return { transition, id, known: named === undefined };
}

/** Entry and exit lengths: scaled down together to fit the window, never under minMs. */
export function fitDurations(
  windowMs: number,
  t: Pick<BrollTransition, 'durationMs' | 'minMs'>,
  hasExit: boolean,
): { entryMs: number; exitMs: number } {
  const total = t.durationMs * (hasExit ? 2 : 1);
  const scale = total > windowMs ? windowMs / total : 1;
  const one = Math.max(Math.min(t.minMs, t.durationMs), Math.round(t.durationMs * scale));
  return { entryMs: one, exitMs: hasExit ? one : 0 };
}

function windowFor(
  item: BrollItem,
  options: { timeline: Timeline; hookEndMs: number | undefined },
): { window: TimeRange; delayed: boolean } | 'dropped' | undefined {
  const full = resolveAnchor(options.timeline, item.anchor);
  if (full === undefined) return undefined;
  const window = {
    startMs: full.startMs,
    endMs: Math.min(full.endMs, options.timeline.durationMs),
  };
  const { hookEndMs } = options;
  if (hookEndMs === undefined || !BROLL_COVERING_LAYOUTS.includes(item.layout)) {
    return { window, delayed: false };
  }
  const after = windowAfterHook(window, hookEndMs);
  if (after === undefined || after.endMs - after.startMs < BROLL_MIN_MS) return 'dropped';
  return { window: after, delayed: after.startMs !== window.startMs };
}

interface Draft {
  item: BrollItem;
  index: number;
  window: TimeRange;
  delayed: boolean;
}

function timingOf(draft: Draft, style: BrollStyle, next: Draft | undefined): ScheduledBroll {
  const { transition, id } = transitionFor(draft.item, style);
  const gap = next === undefined ? Infinity : next.window.startMs - draft.window.endMs;
  const backToBack = gap >= 0 && gap <= BACK_TO_BACK_MS;
  const startMs = draft.window.startMs;
  const endMs = backToBack && next !== undefined ? next.window.startMs : draft.window.endMs;
  const { entryMs, exitMs } = fitDurations(endMs - startMs, transition, !backToBack);
  return {
    item: draft.item,
    index: draft.index,
    transitionId: id,
    delayedByHook: draft.delayed,
    startMs,
    endMs,
    entryMs,
    exitMs,
    entry: transition,
  };
}

/** Output-time windows for every B-roll, after the hook rule and back-to-back handling. */
export function scheduleBroll(input: {
  items: readonly BrollItem[];
  timeline: Timeline;
  hookEndMs: number | undefined;
  style: BrollStyle;
}): { scheduled: ScheduledBroll[]; dropped: string[] } {
  const drafts: Draft[] = [];
  const dropped: string[] = [];
  input.items.forEach((item, index) => {
    const found = windowFor(item, input);
    if (found === 'dropped') dropped.push(item.id);
    else if (found !== undefined && found.window.endMs > found.window.startMs) {
      drafts.push({ item, index, window: found.window, delayed: found.delayed });
    }
  });
  drafts.sort((a, b) => a.window.startMs - b.window.startMs);
  const scheduled = drafts.map((d, i) => timingOf(d, input.style, drafts[i + 1]));
  return { scheduled, dropped };
}
