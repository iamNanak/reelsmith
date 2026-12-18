import {
  BROLL_MIN_MS,
  brollWaitsForHook,
  resolveAnchor,
  type BrollItem,
  type EditPlan,
  type PlanIssue,
  type TimeRange,
  type Timeline,
} from '@reelsmith/schema';
import {
  HELD_FOR_HOOK,
  hookEndMs,
  hookOverlapsVisual,
  overlapsHook,
  windowAfterHook,
} from '../domain/hook-wins.js';
import type { PreparedCue } from './prepare-cues.js';

/**
 * The hook card against the plan's visuals (decision 0013), as plan_edit and render both check
 * it: a split screen or face-circle in the hook time is moved after the hook
 * (HOOK_OVERLAPS_SPLIT); any other visual stays and the hook draws above it
 * (HOOK_OVERLAPS_VISUAL). Featured cues are moved where they are scheduled (prepare-cues.ts,
 * HOOK_OVERLAPS_CUE).
 */

/** When the prepared hook card is last on screen; undefined without a hook. */
export function hookEndOf(cues: readonly PreparedCue[]): number | undefined {
  return hookEndMs(cues.filter((cue) => cue.hook !== undefined).map((cue) => cue.schedule));
}

/** One warning per visual whose anchored words fall in the hook time. */
export function hookVisualIssues(
  plan: EditPlan,
  timeline: Timeline,
  endMs: number | undefined,
): PlanIssue[] {
  if (endMs === undefined) return [];
  return (plan.visuals ?? []).flatMap((visual, i) => {
    const window = resolveAnchor(timeline, visual.anchor);
    if (window === undefined || !overlapsHook(window, endMs)) return [];
    const split = HELD_FOR_HOOK.includes(visual.layout);
    const target = { id: visual.id, split, path: `visuals[${String(i)}]`, layout: visual.layout };
    return [hookOverlapsVisual(target, { endMs, window })];
  });
}

/** BROLL_HOOK_DELAYED or BROLL_HOOK_OVERLAP for one B-roll in the hook time (decision 0014). */
function hookBrollIssue(
  item: BrollItem,
  at: { path: string; endMs: number; window: TimeRange },
): PlanIssue {
  const { endMs, window, path } = at;
  const until = `The hook card is on until ${String(endMs)} ms`;
  if (!brollWaitsForHook(item.layout)) {
    return {
      severity: 'warning',
      code: 'BROLL_HOOK_OVERLAP',
      path,
      message: `${until} and B-roll "${item.id}" starts at ${String(Math.round(window.startMs))} ms; the hook card is drawn above it.`,
      hint: 'Anchor the B-roll to words spoken after the hook, or end the hook earlier.',
    };
  }
  // The same rule as scheduleBroll: what is left after the hook must still be readable.
  const after = windowAfterHook(window, endMs);
  const shown = after !== undefined && after.endMs - after.startMs >= BROLL_MIN_MS;
  const fate = shown
    ? 'starts after the hook'
    : `is not shown (under ${String(BROLL_MIN_MS)} ms is left after the hook)`;
  return {
    severity: 'warning',
    code: 'BROLL_HOOK_DELAYED',
    path,
    message: `${until}, which wins the opening, so ${item.layout} B-roll "${item.id}" ${fate}.`,
    hint: 'Anchor the B-roll to words spoken after the hook, or end the hook earlier (untilWord).',
  };
}

/**
 * One warning per B-roll whose words fall in the hook time: covering layouts wait for the hook
 * (or are dropped), cards and overlays stay under it. Windows are cut at the reel end, as
 * scheduleBroll cuts them.
 */
export function hookBrollIssues(
  plan: EditPlan,
  timeline: Timeline,
  endMs: number | undefined,
): PlanIssue[] {
  if (endMs === undefined) return [];
  return (plan.broll ?? []).flatMap((item, i) => {
    const full = resolveAnchor(timeline, item.anchor);
    if (full === undefined) return [];
    const window = { startMs: full.startMs, endMs: Math.min(full.endMs, timeline.durationMs) };
    if (window.endMs <= window.startMs || !overlapsHook(window, endMs)) return [];
    return [hookBrollIssue(item, { path: `broll[${String(i)}]`, endMs, window })];
  });
}
