import { err, type EditPlan, type PlanIssue, type Result } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import type { PlanSlices } from '../plan-slices.js';
import { prepareEdit } from '../slice-command.js';
import { undefinedIfEmpty, withoutItem } from './id-items.js';

type StageInput = NonNullable<PlanSlices['stages']>[number];
type EditResult = Result<EditCommand, PlanIssue[]>;

/** Puts the speaker on a stage (cut out over a blurred backdrop) over chosen spoken words. */
export function addStage(plan: EditPlan, options: { readonly stage: StageInput }): EditResult {
  const { stage } = options;
  return prepareEdit(plan, {
    key: 'stages',
    value: [...(plan.stages ?? []), stage],
    description: `Added stage ${stage.id}`,
  });
}

export function removeStage(plan: EditPlan, options: { readonly id: string }): EditResult {
  const items = withoutItem(
    { items: plan.stages ?? [], path: 'stages', noun: 'stage' },
    options.id,
  );
  if (!items.ok) return err(items.error);
  return prepareEdit(plan, {
    key: 'stages',
    value: undefinedIfEmpty(items.value),
    description: `Removed stage ${options.id}`,
  });
}
