import { resolveAnchor, type EditPlan, type PlanIssue, type Timeline } from '@reelsmith/schema';
import { hookEndMs, hookOverlapsVisual, overlapsHook } from '../domain/hook-wins.js';
import type { PreparedCue } from './prepare-cues.js';

/**
 * The hook card against the plan's visuals (decision 0013), as plan_edit and render both check
 * it: a split screen in the hook time is moved after the hook (HOOK_OVERLAPS_SPLIT); any other
 * visual stays and the hook draws above it (HOOK_OVERLAPS_VISUAL). Featured cues are moved where
 * they are scheduled (prepare-cues.ts, HOOK_OVERLAPS_CUE).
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
    const split = visual.layout === 'split';
    const target = { id: visual.id, split, path: `visuals[${String(i)}]` };
    return [hookOverlapsVisual(target, { endMs, window })];
  });
}
