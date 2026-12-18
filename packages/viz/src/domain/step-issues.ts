import type { WordAnchor } from '@reelsmith/schema';
import type { VizIssue } from './template.js';
import type { VisualAction } from './steps-slot.js';

/**
 * Problems with a visual's actions (`data.actions`) that need only the anchor (and, when the template says which
 * targets exist, the targets). `targets` undefined skips the target check.
 */
export function stepIssues(
  steps: readonly VisualAction[] | undefined,
  anchor: WordAnchor,
  targets: readonly string[] | undefined,
): VizIssue[] {
  return (steps ?? []).flatMap((step, n) => [
    ...anchorIssue(step, n, anchor),
    ...orderIssue(steps ?? [], n),
    ...targetIssue(step, n, targets),
  ]);
}

const at = (n: number): string => `data.actions.${String(n)}`;

function anchorIssue(step: VisualAction, n: number, anchor: WordAnchor): VizIssue[] {
  if (step.atWord >= anchor.startWord && step.atWord <= anchor.endWord) return [];
  return [
    {
      severity: 'error',
      code: 'ACTION_OUTSIDE_ANCHOR',
      path: at(n),
      message: `Action ${String(n)} is on word ${String(step.atWord)}, outside this visual's words ${String(anchor.startWord)}-${String(anchor.endWord)}.`,
      hint: 'Move the action inside the anchor, or widen the anchor.',
    },
  ];
}

function orderIssue(steps: readonly VisualAction[], n: number): VizIssue[] {
  const before = steps[n - 1];
  const step = steps[n];
  if (before === undefined || step === undefined || step.atWord >= before.atWord) return [];
  return [
    {
      severity: 'error',
      code: 'ACTIONS_OUT_OF_ORDER',
      path: at(n),
      message: `Action ${String(n)} is on word ${String(step.atWord)}, earlier than action ${String(n - 1)} (word ${String(before.atWord)}).`,
      hint: 'List actions in the order the words are spoken (lowest atWord first).',
    },
  ];
}

/** Actions that act on one item of the board; pill and title act on the whole board. */
const TARGETED: ReadonlySet<VisualAction['do']> = new Set(['reveal', 'focus', 'win', 'lose']);

function targetIssue(
  step: VisualAction,
  n: number,
  targets: readonly string[] | undefined,
): VizIssue[] {
  if (targets === undefined) return [];
  if (step.target === undefined) return missingTarget(step, n, targets);
  if (targets.includes(step.target)) return [];
  return [
    {
      severity: 'error',
      code: 'ACTION_TARGET_UNKNOWN',
      path: at(n),
      message: `Action ${String(n)} targets "${step.target}", which this visual does not have.`,
      hint: `Use one of: ${targets.join(', ')}.`,
    },
  ];
}

function missingTarget(step: VisualAction, n: number, targets: readonly string[]): VizIssue[] {
  if (!TARGETED.has(step.do)) return [];
  return [
    {
      severity: 'error',
      code: 'ACTION_TARGET_MISSING',
      path: at(n),
      message: `Action ${String(n)} ("${step.do}") needs a target.`,
      hint: `Use one of: ${targets.join(', ')}.`,
    },
  ];
}
