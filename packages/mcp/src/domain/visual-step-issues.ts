import {
  buildTimeline,
  type Analysis,
  type EditPlan,
  type PlanIssue,
  type Timeline,
} from '@reelsmith/schema';

/** Two actions closer than this in output time blur into one beat. */
export const STEP_GAP_MS = 250;

interface Fired {
  readonly n: number;
  readonly atWord: number;
  /** The shown word it fires on (first with i >= atWord, inside the anchor); undefined if none. */
  readonly word: Timeline['words'][number] | undefined;
}

/**
 * Word-driven actions (`data.actions`) against the cuts: an action on a cut word fires on the next shown word
 * (ACTION_WORD_CUT), and two actions under 250 ms apart in the output read as one (ACTIONS_TOO_CLOSE).
 * Actions that are malformed are left to the viz slot check.
 */
export function visualStepIssues(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  const visuals = plan.visuals ?? [];
  if (!visuals.some((visual) => atWords(visual.data).length > 0)) return [];
  const timeline = buildTimeline(plan, analysis);
  return visuals.flatMap((visual, i) => {
    const fired = atWords(visual.data).map((atWord, n): Fired => ({
      n,
      atWord,
      word: timeline.words.find((word) => word.i >= atWord && word.i <= visual.anchor.endWord),
    }));
    const base = `visuals[${String(i)}].data.actions`;
    return [...cutIssues(fired, base, timeline), ...closeIssues(fired, base)];
  });
}

/** The `atWord` of each action in `data.actions`, or none when absent or malformed. */
function atWords(data: unknown): number[] {
  const steps = (data as { actions?: unknown } | null | undefined)?.actions;
  if (!Array.isArray(steps)) return [];
  const words = steps.map((step: { atWord?: unknown } | null) => step?.atWord);
  return words.every((w): w is number => typeof w === 'number') ? words : [];
}

function cutIssues(fired: readonly Fired[], base: string, timeline: Timeline): PlanIssue[] {
  return fired.flatMap(({ n, atWord, word }) => {
    if (word?.i === atWord) return [];
    const where = `${base}[${String(n)}]`;
    const lands =
      word === undefined
        ? "no later word in this visual's anchor is shown, so it never fires"
        : `it will fire on word ${String(word.i)} ("${word.text}") instead`;
    return [
      {
        severity: 'warning',
        code: 'ACTION_WORD_CUT',
        path: where,
        message: `Action ${String(n)} is on word ${String(atWord)}, which the cuts remove; ${lands}.`,
        hint: `Move atWord to a word that stays in the video${timeline.words.length === 0 ? '' : ' (see the transcript after your cuts)'}.`,
      } satisfies PlanIssue,
    ];
  });
}

function closeIssues(fired: readonly Fired[], base: string): PlanIssue[] {
  return fired.flatMap((step, k) => {
    const before = fired[k - 1];
    if (before === undefined || before.atWord === step.atWord) return [];
    if (before.word === undefined || step.word === undefined) return [];
    const gap = step.word.output.startMs - before.word.output.startMs;
    if (gap >= STEP_GAP_MS) return [];
    return [
      {
        severity: 'warning',
        code: 'ACTIONS_TOO_CLOSE',
        path: `${base}[${String(step.n)}]`,
        message: `Actions ${String(before.n)} and ${String(step.n)} fire ${String(Math.max(gap, 0))} ms apart; under ${String(STEP_GAP_MS)} ms they blur into one beat.`,
        hint: 'Space the actions at least 250 ms of speech apart, or put them on the same word to fire together.',
      } satisfies PlanIssue,
    ];
  });
}
