import type { PlanIssue, RenderReport, TimeRange } from '@reelsmith/schema';
import { cueEvents, withoutHidden, type ScheduledCue } from '../domain/cue-schedule.js';
import type { CueLayer } from '../domain/hook-cue.js';

/** A scheduled cue and the layer it draws on. */
export interface ReportedCue {
  readonly schedule: ScheduledCue;
  readonly layer: CueLayer;
}

type CueEvent = RenderReport['cueEvents'][number];

/** A cue's events: a back cue loses what a split covers; a front cue (the hook) still draws. */
function eventsOf(cue: ReportedCue, splitRanges: readonly TimeRange[]): CueEvent[] {
  const events = cueEvents([cue.schedule]);
  return cue.layer === 'front' ? events : withoutHidden(events, splitRanges);
}

const lengthOf = (list: readonly CueEvent[]) =>
  list.reduce((sum, event) => sum + event.endMs - event.startMs, 0);

/**
 * The report's cue events: when each cue was really on screen. A split screen covers back cues,
 * so those parts are left out, with a CUE_IN_SPLIT warning naming the cues it hid. Front cues
 * (the hook card) keep drawing during a split and are reported whole.
 */
export function reportCues(
  cues: readonly ReportedCue[],
  splitRanges: readonly TimeRange[],
): { events: RenderReport['cueEvents']; issues: PlanIssue[] } {
  const events = cues.flatMap((cue) => eventsOf(cue, splitRanges));
  const all = cueEvents(cues.map((cue) => cue.schedule));
  if (lengthOf(events) === lengthOf(all)) return { events, issues: [] };
  const hidden = cues
    .filter((cue) => cue.layer === 'back')
    .flatMap((cue) => cueEvents([cue.schedule]))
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
