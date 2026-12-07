import {
  buildTimeline,
  closestKey,
  type Analysis,
  type EditPlan,
  type EngineError,
  type PlanIssue,
} from '@reelsmith/schema';
import { bindSlots, readBinderConfigs } from '../domain/slot-binders.js';
import { checkTemplateForBinders } from '../domain/template-check.js';
import type { SlotSchemaValidator } from '../ports/slot-schema-validator.port.js';
import type { StyleSource } from '../ports/style-source.port.js';

export interface ValidateStyleSlotsDeps {
  readonly styles: StyleSource;
  readonly validator: SlotSchemaValidator;
}

export type ValidateStyleSlots = (plan: EditPlan, analysis: Analysis) => Promise<PlanIssue[]>;

/** A problem with the style itself (not the plan's slots), reported at `style.id`. */
function styleIssue(error: EngineError): PlanIssue {
  const issue: PlanIssue = {
    severity: 'error',
    code: error.code,
    path: 'style.id',
    message: error.message,
  };
  return error.hint === undefined ? issue : { ...issue, hint: error.hint };
}

function unknownStyle(id: string, known: readonly string[]): PlanIssue {
  const guess = closestKey(id, known);
  return {
    severity: 'error',
    code: 'STYLE_UNKNOWN',
    path: 'style.id',
    message: `There is no style "${id}".`,
    hint:
      guess === undefined
        ? `Available styles: ${known.join(', ') || 'none'}.`
        : `Did you mean \`${guess}\`?`,
  };
}

/**
 * Checks `plan.style` against its style folder, all at once so the agent can fix everything in
 * one go: the style exists, slots match slots.schema.json, the template has what the binders
 * need, and every anchor points at kept words (via buildTimeline). Used by plan_edit and render.
 */
export function createValidateStyleSlots(deps: ValidateStyleSlotsDeps): ValidateStyleSlots {
  return async (plan, analysis) => {
    const known = await deps.styles.listStyleIds();
    if (!known.includes(plan.style.id)) return [unknownStyle(plan.style.id, known)];
    const style = await deps.styles.readStyle(plan.style.id);
    if (!style.ok) return [styleIssue(style.error)];
    const shape = deps.validator.validate(style.value.slotSchema, plan.style.slots);
    if (!shape.ok) return [styleIssue(shape.error)];
    if (shape.value.length > 0) return shape.value;
    const configs = readBinderConfigs(style.value.slotSchema);
    if (!configs.ok) return [styleIssue(configs.error)];
    const templateIssues = checkTemplateForBinders(style.value.template, configs.value);
    const timeline = buildTimeline(plan, analysis);
    const captionOverrides = plan.captions.overrides;
    const bindInput = { slots: plan.style.slots, timeline, analysis, captionOverrides };
    const bound = bindSlots(bindInput, configs.value);
    return [...templateIssues.map(styleIssue), ...bound.issues];
  };
}
