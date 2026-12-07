import type { EditPlan, PlanIssue, Result } from '@reelsmith/schema';

/**
 * One user edit on an edit plan (command pattern). Both directions are pure: they return a
 * new, fully validated plan and never touch the plan they are given. A failed apply or undo
 * returns fixable issues, so the caller keeps the plan it already had.
 */
export interface EditCommand {
  /** What the edit did, in plain words, for the history list, e.g. `Removed cut cut-3`. */
  readonly description: string;
  apply(plan: EditPlan): Result<EditPlan, PlanIssue[]>;
  undo(plan: EditPlan): Result<EditPlan, PlanIssue[]>;
}

/**
 * Prepares a command against the plan it will change. Every command factory has this shape
 * once its options are bound, e.g. `(plan) => removeCut(plan, { id: 'cut-3' })`.
 */
export type EditStep = (plan: EditPlan) => Result<EditCommand, PlanIssue[]>;
