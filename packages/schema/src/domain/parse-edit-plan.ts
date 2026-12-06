import { EDIT_PLAN_VERSION, EditPlanSchema, type EditPlan } from './edit-plan.js';
import type { PlanIssue } from './issues.js';
import { checkPlanShape } from './plan-shape-rules.js';
import { err, ok, type Result } from './result.js';
import { issuesFromZod } from './zod-issues.js';

function unsupportedVersion(input: unknown): PlanIssue | undefined {
  if (typeof input !== 'object' || input === null || !('version' in input)) {
    return undefined;
  }
  if (input.version === EDIT_PLAN_VERSION) {
    return undefined;
  }
  // JSON.stringify returns undefined for an undefined version, despite its declared type.
  const shown = (JSON.stringify(input.version) as string | undefined) ?? 'undefined';
  return {
    severity: 'error',
    code: 'UNSUPPORTED_VERSION',
    path: 'version',
    message: `Edit-plan version ${shown} is not supported`,
    hint: `This server reads edit-plan version ${String(EDIT_PLAN_VERSION)}; set "version": ${String(EDIT_PLAN_VERSION)} and use the version 1 fields.`,
  };
}

/**
 * Validates untrusted input (from the agent or a file) into an EditPlan.
 * Never throws for bad input; every problem comes back as a PlanIssue.
 */
export function parseEditPlan(input: unknown): Result<EditPlan, PlanIssue[]> {
  const versionIssue = unsupportedVersion(input);
  if (versionIssue !== undefined) {
    return err([versionIssue]);
  }
  const parsed = EditPlanSchema.safeParse(input, { reportInput: true });
  if (!parsed.success) {
    return err(issuesFromZod(parsed.error));
  }
  const issues = checkPlanShape(parsed.data);
  return issues.length > 0 ? err(issues) : ok(parsed.data);
}
