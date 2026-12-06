import type { z } from 'zod';
import { EditPlanSchema, type EditPlan } from './edit-plan.js';
import { err, ok, type Result } from './result.js';

/** Validates untrusted input (from the agent or a file) into an EditPlan. */
export function parseEditPlan(input: unknown): Result<EditPlan, z.ZodError> {
  const parsed = EditPlanSchema.safeParse(input);
  if (parsed.success) {
    return ok(parsed.data);
  }
  return err(parsed.error);
}
