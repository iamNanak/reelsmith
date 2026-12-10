// Where to take before/after stills: the first style cue, and two captions spread over the reel.
// With a hook card, also the `look` guidance times: 0 ms, 400 ms, mid-hook and 200 ms after it.
import {
  buildTimeline,
  resolveAnchor,
  type Analysis,
  type EditPlan,
  type RenderReport,
} from '@reelsmith/schema';

export interface StillTime {
  readonly name: string;
  readonly atMs: number;
}

type CueEvent = RenderReport['cueEvents'][number];

const HOOK_SLOT = 'hook';
/** How long after the hook ends the "captions are back" still is taken. */
const AFTER_HOOK_MS = 200;

const middle = (span: { startMs: number; endMs: number }): number =>
  Math.round((span.startMs + span.endMs) / 2);

function hookTimes(hook: CueEvent | undefined, durationMs: number | undefined): StillTime[] {
  if (hook === undefined) return [];
  const after = hook.endMs + AFTER_HOOK_MS;
  return [
    { name: 'hook-0', atMs: hook.startMs },
    { name: 'hook-400', atMs: hook.startMs + 400 },
    { name: 'hook-mid', atMs: middle(hook) },
    ...(durationMs !== undefined && after >= durationMs
      ? []
      : [{ name: 'hook-after', atMs: after }]),
  ];
}

export function stillTimes(
  report: Pick<RenderReport, 'cueEvents' | 'captionEvents'> & { readonly durationMs?: number },
): StillTime[] {
  const hook = report.cueEvents.find((event) => event.slot === HOOK_SLOT);
  const cue = report.cueEvents.find((event) => event.slot !== HOOK_SLOT);
  const captions = report.captionEvents;
  const picks = [1, 2].flatMap((third) => {
    const event = captions[Math.floor((captions.length * third) / 3)];
    return event === undefined ? [] : [{ name: `caption-${String(third)}`, atMs: middle(event) }];
  });
  return [
    ...hookTimes(hook, report.durationMs),
    ...(cue === undefined ? [] : [{ name: 'cue', atMs: middle(cue) }]),
    ...picks,
  ];
}

/** One still per B-roll at the middle of its window in the finished reel, named `broll-<id>`. */
export function brollStillTimes(plan: EditPlan, analysis: Analysis): StillTime[] {
  const timeline = buildTimeline(plan, analysis);
  return (plan.broll ?? []).flatMap((item): StillTime[] => {
    const window = resolveAnchor(timeline, item.anchor);
    return window === undefined ? [] : [{ name: `broll-${item.id}`, atMs: middle(window) }];
  });
}
