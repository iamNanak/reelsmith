import type { EditPlan, RenderReport } from '@reelsmith/schema';

/**
 * What to check on a reel with a hook card (decision 0013, look guidance): frames at explicit
 * times, because look's own picks skip frame 0, where the card matters most (the thumbnail).
 * Pure.
 */

const CHECKS =
  'check the whole text is inside the frame, not over the face, not touching the captions, readable at size "small", and that captions come back after it';

/** Said by plan_edit and revise when the plan has a hook; render's reply gives exact times. */
export const HOOK_PLAN_LOOK = `hook card: after render, call look with atMs 0, 400, the middle of the hook and 200 ms after it ends (render's reply gives the times); ${CHECKS}.`;

export function planHasHook(plan: EditPlan): boolean {
  const hook = plan.style.slots['hook'];
  return typeof hook === 'object' && hook !== null;
}

/** 0, 400, the middle and the end + 200 ms, in order, once each, inside the reel. */
export function hookLookTimes(
  hook: { readonly startMs: number; readonly endMs: number },
  durationMs: number,
): number[] {
  const middle = Math.round((hook.startMs + hook.endMs) / 2);
  const wanted = [0, 400, middle, hook.endMs + 200];
  const last = Math.max(0, durationMs - 1);
  return [...new Set(wanted.map((ms) => Math.min(Math.max(0, ms), last)))].sort((a, b) => a - b);
}

/** The render reply's line when the reel drew a hook card; none otherwise. */
export function hookRenderLook(report: RenderReport | undefined): string[] {
  const hook = report?.cueEvents.find((event) => event.slot === 'hook');
  if (report === undefined || hook === undefined) return [];
  const times = hookLookTimes(hook, report.durationMs);
  const span = `${String(hook.startMs)}–${String(hook.endMs)} ms`;
  return [
    `hook card (${span}): call look with this jobId and atMs [${times.join(', ')}]; ${CHECKS}.`,
  ];
}
