import { err, type EditPlan, type PlanIssue, type Result } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import type { PlanSlices } from '../plan-slices.js';
import { prepareEdit } from '../slice-command.js';
import { undefinedIfEmpty, withChangedItem, withoutItem, type ItemList } from './id-items.js';

type VisualInput = NonNullable<PlanSlices['visuals']>[number];
type EditResult = Result<EditCommand, PlanIssue[]>;

/** Fields of a visual an update may change; given fields replace the old ones whole. */
export type VisualChanges = Partial<Omit<VisualInput, 'id'>>;

function visualList(plan: EditPlan): ItemList<VisualInput> {
  return { items: plan.visuals ?? [], path: 'visuals', noun: 'visual' };
}

/** Places a data visual (a VizSpec with an id), anchored to transcript words. */
export function addVisual(plan: EditPlan, options: { readonly visual: VisualInput }): EditResult {
  const { visual } = options;
  return prepareEdit(plan, {
    key: 'visuals',
    value: [...(plan.visuals ?? []), visual],
    description: `Added visual ${visual.id} (${visual.template})`,
  });
}

export function removeVisual(plan: EditPlan, options: { readonly id: string }): EditResult {
  const visuals = withoutItem(visualList(plan), options.id);
  if (!visuals.ok) {
    return err(visuals.error);
  }
  return prepareEdit(plan, {
    key: 'visuals',
    value: undefinedIfEmpty(visuals.value),
    description: `Removed visual ${options.id}`,
  });
}

/** Changes some fields of a visual ("make the bars blue": new `data`). `data` is replaced whole. */
export function updateVisual(
  plan: EditPlan,
  options: { readonly id: string; readonly changes: VisualChanges },
): EditResult {
  const { id, changes } = options;
  const visuals = withChangedItem(visualList(plan), {
    id,
    change: (visual) => ({ ...visual, ...changes }),
  });
  if (!visuals.ok) {
    return err(visuals.error);
  }
  return prepareEdit(plan, {
    key: 'visuals',
    value: visuals.value,
    description: `Updated visual ${id} (${Object.keys(changes).join(', ')})`,
  });
}
