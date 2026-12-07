import { err, ok, type EditPlan, type PlanIssue, type Result } from '@reelsmith/schema';
import type { EditCommand, EditStep } from './edit-command.js';
import { emptyEdit } from './edit-issues.js';

type Direction = (command: EditCommand, plan: EditPlan) => Result<EditPlan, PlanIssue[]>;

/** Runs every command in order; the first failure stops the run and the plan is left as given. */
function runAll(
  plan: EditPlan,
  commands: readonly EditCommand[],
  direction: Direction,
): Result<EditPlan, PlanIssue[]> {
  let current = plan;
  for (const command of commands) {
    const next = direction(command, current);
    if (!next.ok) {
      return next;
    }
    current = next.value;
  }
  return ok(current);
}

/**
 * One user request made of several commands, applied in order and undone in reverse as one
 * step. Every inner command validates its own result, so each step must leave a valid plan.
 */
export function compositeCommand(
  description: string,
  commands: readonly EditCommand[],
): EditCommand {
  const steps = [...commands];
  const reversed = [...commands].reverse();
  return {
    description,
    apply: (plan) => runAll(plan, steps, (command, current) => command.apply(current)),
    undo: (plan) => runAll(plan, reversed, (command, current) => command.undo(current)),
  };
}

function stepIssues(index: number, issues: readonly PlanIssue[]): PlanIssue[] {
  return issues.map((issue) => ({
    ...issue,
    message: `Step ${String(index + 1)}: ${issue.message}`,
  }));
}

function prepareAndApply(
  step: EditStep,
  plan: EditPlan,
): Result<{ command: EditCommand; plan: EditPlan }, PlanIssue[]> {
  const prepared = step(plan);
  if (!prepared.ok) {
    return prepared;
  }
  const applied = prepared.value.apply(plan);
  return applied.ok ? ok({ command: prepared.value, plan: applied.value }) : applied;
}

export interface CompositeEdit {
  /** Shown in the history; defaults to the step descriptions joined with "; ". */
  readonly description?: string;
  readonly steps: readonly EditStep[];
}

/**
 * Prepares a composite edit. Each step is prepared against the plan the steps before it
 * produce, so a later step can address an item an earlier step added.
 */
export function buildComposite(
  plan: EditPlan,
  edit: CompositeEdit,
): Result<EditCommand, PlanIssue[]> {
  if (edit.steps.length === 0) {
    return err([emptyEdit()]);
  }
  const commands: EditCommand[] = [];
  let current = plan;
  for (const [index, step] of edit.steps.entries()) {
    const done = prepareAndApply(step, current);
    if (!done.ok) {
      return err(stepIssues(index, done.error));
    }
    commands.push(done.value.command);
    current = done.value.plan;
  }
  const description = edit.description ?? commands.map((c) => c.description).join('; ');
  return ok(compositeCommand(description, commands));
}
