import { err, type EditPlan, type PlanIssue, type Result } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import type { PlanSlices } from '../plan-slices.js';
import { prepareEdit } from '../slice-command.js';
import { undefinedIfEmpty, withChangedItem, withoutItem, type ItemList } from './id-items.js';

type BrollInput = NonNullable<PlanSlices['broll']>[number];
type EditResult = Result<EditCommand, PlanIssue[]>;

/** Fields of a B-roll item an update may change; an undefined value clears an optional field. */
export type BrollChanges = Partial<Omit<BrollInput, 'id'>>;

function brollList(plan: EditPlan): ItemList<BrollInput> {
  return { items: plan.broll ?? [], path: 'broll', noun: 'B-roll item' };
}

/** Shows the user's own picture over chosen spoken words. */
export function addBroll(plan: EditPlan, options: { readonly broll: BrollInput }): EditResult {
  const { broll } = options;
  return prepareEdit(plan, {
    key: 'broll',
    value: [...(plan.broll ?? []), broll],
    description: `Added B-roll ${broll.id} (${broll.layout})`,
  });
}

export function removeBroll(plan: EditPlan, options: { readonly id: string }): EditResult {
  const items = withoutItem(brollList(plan), options.id);
  if (!items.ok) {
    return err(items.error);
  }
  return prepareEdit(plan, {
    key: 'broll',
    value: undefinedIfEmpty(items.value),
    description: `Removed B-roll ${options.id}`,
  });
}

/** Changes some fields of a B-roll item; given fields replace the old ones whole. */
export function updateBroll(
  plan: EditPlan,
  options: { readonly id: string; readonly changes: BrollChanges },
): EditResult {
  const { id, changes } = options;
  const items = withChangedItem(brollList(plan), {
    id,
    change: (item) => withoutUndefined({ ...item, ...changes }),
  });
  if (!items.ok) {
    return err(items.error);
  }
  return prepareEdit(plan, {
    key: 'broll',
    value: items.value,
    description: `Updated B-roll ${id} (${Object.keys(changes).join(', ')})`,
  });
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}
