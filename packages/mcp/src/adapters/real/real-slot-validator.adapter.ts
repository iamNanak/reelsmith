import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';
import type { SlotValidator } from '../../ports/catalog.port.js';

/** The slice of @reelsmith/render's `Renderer` this adapter uses. */
export interface SlotChecker {
  validateStyleSlots(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>;
}

/** Slot checks from render: the same checks render runs again just before drawing. */
export function createRealSlotValidator(engine: SlotChecker): SlotValidator {
  return { validate: (plan, analysis) => engine.validateStyleSlots(plan, analysis) };
}
