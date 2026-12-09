import type { Services } from '../../application/services.js';
import { HOOK_PLAN_LOOK, planHasHook } from '../../domain/hook-look.js';

/** The look guidance line for a saved plan with a hook card (plan_edit, revise, undo, redo). */
export async function hookPlanLines(services: Services, planId: string): Promise<string[]> {
  const plan = await services.work.loadPlan(planId);
  return plan.ok && planHasHook(plan.value) ? [HOOK_PLAN_LOOK] : [];
}
