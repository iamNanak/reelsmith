import { err, type EditPlan, type PlanIssue, type Result, type TimeRange } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import type { PlanSlices } from '../plan-slices.js';
import { prepareEdit } from '../slice-command.js';
import {
  formatRange,
  sortByStart,
  withChangedItem,
  withoutItem,
  type ItemList,
} from './id-items.js';

type CutInput = PlanSlices['cuts'][number];
type EditResult = Result<EditCommand, PlanIssue[]>;

function cutList(plan: EditPlan): ItemList<CutInput> {
  return { items: plan.cuts, path: 'cuts', noun: 'cut' };
}

/** Removes a stretch of source footage. The cut is placed in time order. */
export function addCut(plan: EditPlan, options: { readonly cut: CutInput }): EditResult {
  const { cut } = options;
  return prepareEdit(plan, {
    key: 'cuts',
    value: sortByStart([...plan.cuts, cut]),
    description: `Added cut ${cut.id} (${formatRange(cut.range)})`,
  });
}

/** Keeps the footage a cut removed. */
export function removeCut(plan: EditPlan, options: { readonly id: string }): EditResult {
  const cuts = withoutItem(cutList(plan), options.id);
  if (!cuts.ok) {
    return err(cuts.error);
  }
  return prepareEdit(plan, {
    key: 'cuts',
    value: cuts.value,
    description: `Removed cut ${options.id}`,
  });
}

/** Moves a cut's edges; the cut list is put back in time order. */
export function retimeCut(
  plan: EditPlan,
  options: { readonly id: string; readonly range: TimeRange },
): EditResult {
  const { id, range } = options;
  const cuts = withChangedItem(cutList(plan), { id, change: (cut) => ({ ...cut, range }) });
  if (!cuts.ok) {
    return err(cuts.error);
  }
  return prepareEdit(plan, {
    key: 'cuts',
    value: sortByStart(cuts.value),
    description: `Retimed cut ${id} to ${formatRange(range)}`,
  });
}
