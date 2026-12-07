import { err, ok, type PlanIssue, type Result } from '@reelsmith/schema';

/** One saved plan in a clip's edit history, with what was done to reach it. */
export interface RevisionEntry {
  readonly planId: string;
  readonly description: string;
}

/**
 * A clip's linear edit history as plan ids. Plans are saved by content hash and never
 * deleted, so undo and redo only move `cursor`; the history survives a server restart.
 * `entries[cursor]` is the current plan.
 */
export interface RevisionLog {
  readonly version: 1;
  readonly entries: readonly RevisionEntry[];
  readonly cursor: number;
}

export const ORIGINAL_DESCRIPTION = 'Plan as saved by plan_edit';

/** The current plan of a history; undefined for an empty one. */
export function currentPlanId(log: RevisionLog): string | undefined {
  return log.entries[log.cursor]?.planId;
}

/**
 * Adds a revision of `fromPlanId`. Revising the current plan drops anything undone after it
 * (as in any editor); revising a plan the history does not hold as current starts a new
 * history from that plan.
 */
export function recordRevision(
  log: RevisionLog | undefined,
  change: { readonly fromPlanId: string; readonly toPlanId: string; readonly description: string },
): RevisionLog {
  const kept =
    log !== undefined && currentPlanId(log) === change.fromPlanId
      ? log.entries.slice(0, log.cursor + 1)
      : [{ planId: change.fromPlanId, description: ORIGINAL_DESCRIPTION }];
  const entries = [...kept, { planId: change.toPlanId, description: change.description }];
  return { version: 1, entries, cursor: entries.length - 1 };
}

/** What an undo or redo did: the plan it left and the plan it moved to. */
export interface RevisionStep {
  readonly log: RevisionLog;
  readonly from: RevisionEntry;
  readonly to: RevisionEntry;
  /** The edit that was undone or redone. */
  readonly description: string;
}

export function stepBack(log: RevisionLog | undefined): Result<RevisionStep, PlanIssue> {
  const from = log?.entries[log.cursor];
  const to = log?.entries[log.cursor - 1];
  if (log === undefined || from === undefined || to === undefined) {
    return err(nothingTo('undo'));
  }
  return ok({ log: { ...log, cursor: log.cursor - 1 }, from, to, description: from.description });
}

export function stepForward(log: RevisionLog | undefined): Result<RevisionStep, PlanIssue> {
  const from = log?.entries[log.cursor];
  const to = log?.entries[log.cursor + 1];
  if (log === undefined || from === undefined || to === undefined) {
    return err(nothingTo('redo'));
  }
  return ok({ log: { ...log, cursor: log.cursor + 1 }, from, to, description: to.description });
}

function nothingTo(action: 'undo' | 'redo'): PlanIssue {
  return {
    severity: 'error',
    code: action === 'undo' ? 'NOTHING_TO_UNDO' : 'NOTHING_TO_REDO',
    path: '',
    message: `There is no edit to ${action} for this clip.`,
    hint:
      action === 'undo'
        ? 'Only changes made with revise can be undone.'
        : 'Redo only brings back an edit that undo removed, before any new revise.',
  };
}

/** The history for the agent, oldest first: "  2. Removed cut cut-3  ← current". */
export function historyLines(log: RevisionLog): string[] {
  return log.entries.map((entry, i) => {
    let marker = '';
    if (i === log.cursor) marker = '  ← current';
    if (i > log.cursor) marker = '  (undone)';
    return `  ${String(i)}. ${entry.description} (${entry.planId})${marker}`;
  });
}
