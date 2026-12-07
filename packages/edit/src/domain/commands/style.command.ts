import { err, type EditPlan, type PlanIssue, type Result } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import { itemNotFound } from '../edit-issues.js';
import { prepareEdit } from '../slice-command.js';

type EditResult = Result<EditCommand, PlanIssue[]>;
type Slots = EditPlan['style']['slots'];

/**
 * Switches to another designer style. Slots are kept unless new ones are given: the new
 * style's slot schema (checked in render) then reports any slot it does not accept.
 */
export function swapStyle(
  plan: EditPlan,
  options: { readonly id: string; readonly slots?: Slots },
): EditResult {
  const slots = options.slots ?? plan.style.slots;
  return prepareEdit(plan, {
    key: 'style',
    value: { ...plan.style, id: options.id, slots },
    description: `Swapped style to ${options.id}`,
  });
}

/** Fills one style slot (its shape comes from the style's slots.schema.json). */
export function setStyleSlot(
  plan: EditPlan,
  options: { readonly slot: string; readonly value: unknown },
): EditResult {
  const slots = { ...plan.style.slots, [options.slot]: options.value };
  return prepareEdit(plan, {
    key: 'style',
    value: { ...plan.style, slots },
    description: `Set style slot ${options.slot}`,
  });
}

/** Empties one style slot. */
export function clearStyleSlot(plan: EditPlan, options: { readonly slot: string }): EditResult {
  const { slot } = options;
  const known = Object.keys(plan.style.slots);
  if (!known.includes(slot)) {
    return err([itemNotFound({ path: 'style.slots', noun: 'style slot', id: slot, known })]);
  }
  const slots = Object.fromEntries(
    Object.entries(plan.style.slots).filter(([key]) => key !== slot),
  );
  return prepareEdit(plan, {
    key: 'style',
    value: { ...plan.style, slots },
    description: `Cleared style slot ${slot}`,
  });
}
