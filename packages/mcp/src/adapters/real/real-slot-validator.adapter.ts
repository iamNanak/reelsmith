import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';
import type { BrollMediaMap } from '../../ports/broll-probe.port.js';
import type { SlotValidator } from '../../ports/catalog.port.js';

/** The slice of @reelsmith/render's `Renderer` this adapter uses. */
export interface SlotChecker {
  validateStyleSlots(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>;
  validateBroll(plan: EditPlan, analysis: Analysis, media: BrollMediaMap): Promise<PlanIssue[]>;
}

/** Slot and B-roll checks from render: the same checks render runs again just before drawing. */
export function createRealSlotValidator(engine: SlotChecker): SlotValidator {
  return {
    validate: (plan, analysis) => engine.validateStyleSlots(plan, analysis),
    validateBroll: (plan, analysis, media) => engine.validateBroll(plan, analysis, media),
  };
}
