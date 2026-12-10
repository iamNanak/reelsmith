import type { Services } from '../../application/services.js';
import { brollLookTimes, brollPlanLook } from '../../domain/broll-look.js';
import { HOOK_PLAN_LOOK, planHasHook } from '../../domain/hook-look.js';

/** The look guidance line for a saved plan with a hook card (plan_edit, revise, undo, redo). */
export async function hookPlanLines(services: Services, planId: string): Promise<string[]> {
  const plan = await services.work.loadPlan(planId);
  return plan.ok && planHasHook(plan.value) ? [HOOK_PLAN_LOOK] : [];
}

/** The look guidance line for a saved plan with B-roll, naming each B-roll's middle. */
export async function brollPlanLines(services: Services, planId: string): Promise<string[]> {
  const plan = await services.work.loadPlan(planId);
  if (!plan.ok || (plan.value.broll ?? []).length === 0) return [];
  const stored = await services.work.loadAnalysis(plan.value.source.analysisId);
  if (!stored.ok) return [];
  const times = brollLookTimes(plan.value, stored.value.analysis);
  return times.length === 0 ? [] : [brollPlanLook(times)];
}
