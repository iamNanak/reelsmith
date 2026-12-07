import {
  checkPlanAgainstAnalysis,
  err,
  hasErrors,
  ok,
  type Analysis,
  type EditPlan,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import type { EditCommand } from '../domain/edit-command.js';

export interface EditHistoryOptions {
  /**
   * The analysis the plan was written from. When given, every edit and redo is also checked
   * against it (word indexes, times inside the clip, cuts that split words): errors reject
   * the edit, warnings come back with the outcome.
   */
  readonly analysis?: Analysis;
}

/** The plan after an edit, undo or redo, and what the analysis check found in it. */
export interface EditOutcome {
  readonly plan: EditPlan;
  readonly description: string;
  /** Issues from the analysis check: warnings for an edit or redo; anything for an undo. */
  readonly issues: readonly PlanIssue[];
}

export interface HistoryEntry {
  readonly description: string;
  /** True for undone entries, which redo can bring back until a new edit is made. */
  readonly undone: boolean;
}

function nothingTo(action: 'undo' | 'redo'): PlanIssue {
  return {
    severity: 'error',
    code: action === 'undo' ? 'NOTHING_TO_UNDO' : 'NOTHING_TO_REDO',
    path: '',
    message: `There is no edit to ${action}`,
    hint: 'Check the history entries before asking to undo or redo.',
  };
}

/**
 * A linear undo/redo history over one plan. It holds the current plan in memory only;
 * saving the plan is the caller's job. A failed edit, undo or redo changes nothing.
 */
export class EditHistory {
  #plan: EditPlan;
  readonly #analysis: Analysis | undefined;
  readonly #done: EditCommand[] = [];
  readonly #undone: EditCommand[] = [];

  constructor(plan: EditPlan, options: EditHistoryOptions = {}) {
    this.#plan = plan;
    this.#analysis = options.analysis;
  }

  get plan(): EditPlan {
    return this.#plan;
  }

  get canUndo(): boolean {
    return this.#done.length > 0;
  }

  get canRedo(): boolean {
    return this.#undone.length > 0;
  }

  /** Oldest first: the applied edits, then the undone ones in the order redo brings them back. */
  entries(): HistoryEntry[] {
    const done = this.#done.map((command) => ({ description: command.description, undone: false }));
    const undone = [...this.#undone]
      .reverse()
      .map((command) => ({ description: command.description, undone: true }));
    return [...done, ...undone];
  }

  /** Applies a new edit. On success the redo stack is cleared. */
  apply(command: EditCommand): Result<EditOutcome, PlanIssue[]> {
    const outcome = this.#forward(command);
    if (outcome.ok) {
      this.#undone.length = 0;
    }
    return outcome;
  }

  undo(): Result<EditOutcome, PlanIssue[]> {
    const command = this.#done.at(-1);
    if (command === undefined) {
      return err([nothingTo('undo')]);
    }
    const plan = command.undo(this.#plan);
    if (!plan.ok) {
      return plan;
    }
    this.#done.pop();
    this.#undone.push(command);
    return ok(this.#settle(plan.value, command, this.#check(plan.value)));
  }

  redo(): Result<EditOutcome, PlanIssue[]> {
    const command = this.#undone.at(-1);
    if (command === undefined) {
      return err([nothingTo('redo')]);
    }
    const outcome = this.#forward(command);
    if (outcome.ok) {
      this.#undone.pop();
    }
    return outcome;
  }

  #forward(command: EditCommand): Result<EditOutcome, PlanIssue[]> {
    const plan = command.apply(this.#plan);
    if (!plan.ok) {
      return plan;
    }
    const issues = this.#check(plan.value);
    if (hasErrors(issues)) {
      return err(issues);
    }
    this.#done.push(command);
    return ok(this.#settle(plan.value, command, issues));
  }

  #settle(plan: EditPlan, command: EditCommand, issues: PlanIssue[]): EditOutcome {
    this.#plan = plan;
    return { plan, description: command.description, issues };
  }

  #check(plan: EditPlan): PlanIssue[] {
    return this.#analysis === undefined ? [] : checkPlanAgainstAnalysis(plan, this.#analysis);
  }
}
