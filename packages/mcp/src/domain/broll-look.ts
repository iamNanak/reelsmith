import { buildTimeline, resolveAnchor, type Analysis, type EditPlan } from '@reelsmith/schema';

/**
 * What to check on a reel with B-roll (decision 0014, look guidance). The times come from the
 * plan, not the render report (0014: no RenderReport change). Pure.
 */

/**
 * The middle of each B-roll's words in the reel (output ms), in plan order. A B-roll whose
 * words are all cut has no time. A covering B-roll that waits for the hook may start later
 * than its words, so its middle can still be the speaker; look shows which.
 */
export function brollLookTimes(plan: EditPlan, analysis: Analysis): number[] {
  const items = plan.broll ?? [];
  if (items.length === 0) return [];
  const timeline = buildTimeline(plan, analysis);
  return items.flatMap((item) => {
    const window = resolveAnchor(timeline, item.anchor);
    return window === undefined ? [] : [Math.round((window.startMs + window.endMs) / 2)];
  });
}

/** Said by plan_edit and revise when the plan has B-roll. */
export function brollPlanLook(times: readonly number[]): string {
  return `B-roll: after render, call look with atMs [${times.join(', ')}] (the middle of each B-roll) to check each B-roll: the right picture, its subject not cropped away, and the captions still readable on top.`;
}
