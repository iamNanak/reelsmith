import type { PlanIssue, RenderReport, TimeRange } from '@reelsmith/schema';
import { cueEvents, withoutHidden, type ScheduledCue } from '../domain/cue-schedule.js';

/**
 * The report's cue events: when each cue was really on screen. A split screen covers the cue,
 * so those parts are left out, with a CUE_IN_SPLIT warning naming the cues it hid.
 */
export function reportCues(
  schedule: readonly ScheduledCue[],
  splitRanges: readonly TimeRange[],
): { events: RenderReport['cueEvents']; issues: PlanIssue[] } {
  const all = cueEvents(schedule);
  const events = withoutHidden(all, splitRanges);
  const length = (list: typeof all) => list.reduce((sum, e) => sum + e.endMs - e.startMs, 0);
  if (length(events) === length(all)) return { events, issues: [] };
  const hidden = all
    .filter((event) =>
      splitRanges.some((range) => event.startMs < range.endMs && range.startMs < event.endMs),
    )
    .map((event) => event.id);
  const message = `A split screen covers cue${hidden.length === 1 ? '' : 's'} ${hidden.join(', ')} while it is on, so ${hidden.length === 1 ? 'it is' : 'they are'} hidden there.`;
  const hint = 'Anchor the cue to words outside the split, or move the split.';
  return {
    events,
    issues: [{ severity: 'warning', code: 'CUE_IN_SPLIT', path: 'style.slots', message, hint }],
  };
}
