import {
  buildTimeline,
  resolveAnchor,
  toOutputMs,
  type EditPlan,
  type PlanIssue,
  type Timeline,
} from '@reelsmith/schema';
import {
  anchorOf,
  changeTimes,
  hookSlot,
  hookStillFires,
  type PacingFacts,
} from './pacing-issues.js';

/**
 * Opening hook (retention): something other than speech must grab attention in the first second.
 * A jump cut alone does not count. Silent when HOOK_STILL already fires, so the two never
 * both appear.
 */
const HOOK_MOMENT_MS = 1000;
const MIN_REEL_MS = 5000;

export function openingIssues(facts: PacingFacts): PlanIssue[] {
  const { plan, analysis } = facts;
  const timeline = buildTimeline(plan, analysis);
  if (timeline.words.length === 0 || timeline.durationMs < MIN_REEL_MS) return [];
  if (hookSlot(plan) !== undefined) return [];
  if (hookStillFires(plan, changeTimes(plan, timeline))) return [];
  if (hookMoments(plan, timeline).some((ms) => ms <= HOOK_MOMENT_MS)) return [];
  return [
    {
      severity: 'warning',
      code: 'NO_HOOK',
      path: 'style.slots.hook',
      message:
        'Nothing grabs attention in the first second: no hook card, big word, visual or camera move before 1.0 s.',
      hint: 'Add a hook card (style.slots.hook), a featured cue on a word in the first second, or start on a visual.',
    },
  ];
}

/** Output starts of the hook moment types: featured cue, visual, B-roll, camera move, grade range. */
function hookMoments(plan: EditPlan, timeline: Timeline): number[] {
  const featured = plan.style.slots['featured'];
  const anchors = [
    ...(Array.isArray(featured) ? featured : []).map(anchorOf),
    ...(plan.visuals ?? []).map((visual) => visual.anchor),
    ...(plan.broll ?? []).map((item) => item.anchor),
    ...(plan.grade?.ranges ?? []).map((range) => range.anchor),
  ].flatMap((anchor) => {
    const range = anchor === undefined ? undefined : resolveAnchor(timeline, anchor);
    return range === undefined ? [] : [range.startMs];
  });
  const camera = (plan.camera?.moves ?? []).map((move) => toOutputMs(timeline, move.range.startMs));
  return [...anchors, ...camera].filter((ms): ms is number => ms !== undefined);
}
