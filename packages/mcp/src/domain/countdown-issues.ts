import { countdownTiming, EXIT_MS, LEAD_MS, visualActiveRange } from '@reelsmith/viz';
import {
  buildTimeline,
  type Analysis,
  type EditPlan,
  type PlanIssue,
  type Timeline,
} from '@reelsmith/schema';

type Visual = NonNullable<EditPlan['visuals']>[number];

/** `data.from` when it is a whole number, else undefined (the slot check reports the rest). */
function fromOf(visual: Visual): number | undefined {
  const from = (visual.data as { from?: unknown } | null | undefined)?.from;
  return typeof from === 'number' && Number.isInteger(from) ? from : undefined;
}

function shownWords(visual: Visual, timeline: Timeline): Timeline['words'] {
  return timeline.words.filter(
    (word) => word.i >= visual.anchor.startWord && word.i <= visual.anchor.endWord,
  );
}

function windowOf(words: Timeline['words']) {
  const first = words[0];
  const last = words.at(-1);
  if (first === undefined || last === undefined) return undefined;
  return { startMs: first.output.startMs, endMs: last.output.endMs };
}

/**
 * A countdown that cannot show one number per second inside its visual is sped up. Warn, so the agent can anchor it
 * on more words or count from less (COUNTDOWN_COMPRESSED).
 */
export function countdownIssues(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  const visuals = plan.visuals ?? [];
  if (!visuals.some((visual) => visual.template === 'countdown')) return [];
  const timeline = buildTimeline(plan, analysis);
  const windows = visuals.map((visual) => windowOf(shownWords(visual, timeline)));
  return visuals.flatMap((visual, i): PlanIssue[] => {
    const from = fromOf(visual);
    const words = shownWords(visual, timeline);
    const window = windows[i];
    if (visual.template !== 'countdown' || from === undefined || window === undefined) return [];
    const next = windows[i + 1]?.startMs;
    const range = visualActiveRange({
      window,
      words,
      ...(next === undefined ? {} : { exitByMs: next - LEAD_MS }),
    });
    const durationMs = range.endMs - range.startMs;
    const spoken = words.map((word) => ({
      i: word.i,
      text: word.text,
      startMs: word.output.startMs - range.startMs,
      endMs: word.output.endMs - range.startMs,
    }));
    const timing = countdownTiming(
      { durationMs, exitStartMs: Math.max(0, durationMs - EXIT_MS), spoken },
      from,
    );
    if (!timing.compressed) return [];
    const seconds = Math.round((timing.tickMs * from) / 100) / 10;
    return [
      {
        severity: 'warning',
        code: 'COUNTDOWN_COMPRESSED',
        path: `visuals[${String(i)}].data.from`,
        message: `${String(from)} seconds are counted in ${String(seconds)} s, so each number shows for ${String(Math.round(timing.tickMs))} ms`,
        hint: 'Anchor the countdown on more words, or count from a smaller number.',
      },
    ];
  });
}
