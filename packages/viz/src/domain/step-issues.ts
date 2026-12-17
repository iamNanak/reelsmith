import type { WordAnchor } from '@reelsmith/schema';
import type { VizIssue } from './template.js';
import type { Step } from './steps-slot.js';

/**
 * Problems with a visual's steps that need only the anchor (and, when the template says which
 * targets exist, the targets). `targets` undefined skips the target check.
 */
export function stepIssues(
  steps: readonly Step[] | undefined,
  anchor: WordAnchor,
  targets: readonly string[] | undefined,
): VizIssue[] {
  return (steps ?? []).flatMap((step, n) => [
    ...anchorIssue(step, n, anchor),
    ...orderIssue(steps ?? [], n),
    ...targetIssue(step, n, targets),
  ]);
}

const at = (n: number): string => `data.steps.${String(n)}`;

function anchorIssue(step: Step, n: number, anchor: WordAnchor): VizIssue[] {
  if (step.atWord >= anchor.startWord && step.atWord <= anchor.endWord) return [];
  return [
    {
      severity: 'error',
      code: 'STEP_OUTSIDE_ANCHOR',
      path: at(n),
      message: `Step ${String(n)} is on word ${String(step.atWord)}, outside this visual's words ${String(anchor.startWord)}-${String(anchor.endWord)}.`,
      hint: 'Move the step inside the anchor, or widen the anchor.',
    },
  ];
}

function orderIssue(steps: readonly Step[], n: number): VizIssue[] {
  const before = steps[n - 1];
  const step = steps[n];
  if (before === undefined || step === undefined || step.atWord >= before.atWord) return [];
  return [
    {
      severity: 'error',
      code: 'STEPS_OUT_OF_ORDER',
      path: at(n),
      message: `Step ${String(n)} is on word ${String(step.atWord)}, earlier than step ${String(n - 1)} (word ${String(before.atWord)}).`,
      hint: 'List steps in the order the words are spoken (lowest atWord first).',
    },
  ];
}

function targetIssue(step: Step, n: number, targets: readonly string[] | undefined): VizIssue[] {
  if (targets === undefined || step.target === undefined || targets.includes(step.target)) {
    return [];
  }
  return [
    {
      severity: 'error',
      code: 'STEP_TARGET_UNKNOWN',
      path: at(n),
      message: `Step ${String(n)} targets "${step.target}", which this visual does not have.`,
      hint: `Use one of: ${targets.join(', ')}.`,
    },
  ];
}
