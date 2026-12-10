import { err, ok, type PlanIssue, type Result } from '@reelsmith/schema';
import { expandPath } from './plan-input.js';
import type { RevisionCommand } from './revise-commands.js';

/**
 * B-roll paths in revise commands get the same treatment as `broll[].path` in plan_edit (quotes,
 * file://, ~, Windows paths), before the edit package checks them as absolute. Every bad path is
 * reported at once, at `commands[i].broll.path` or `commands[i].changes.path`.
 */
export function expandRevisionPaths(
  commands: readonly RevisionCommand[],
  homeDir: string,
): Result<RevisionCommand[], PlanIssue[]> {
  const issues: PlanIssue[] = [];
  const expanded = commands.map((command, i) => {
    const result = expandOne(command, { homeDir, index: i });
    if (result.ok) return result.value;
    issues.push(result.error);
    return command;
  });
  return issues.length > 0 ? err(issues) : ok(expanded);
}

function expandOne(
  command: RevisionCommand,
  where: { homeDir: string; index: number },
): Result<RevisionCommand, PlanIssue> {
  const at = (field: string): string => `commands[${String(where.index)}].${field}.path`;
  if (command.op === 'add_broll') {
    const path = expandPath(command.broll.path, { homeDir: where.homeDir, at: at('broll') });
    return path.ok
      ? ok({ ...command, broll: { ...command.broll, path: String(path.value) } })
      : path;
  }
  if (command.op === 'update_broll' && command.changes.path !== undefined) {
    const path = expandPath(command.changes.path, { homeDir: where.homeDir, at: at('changes') });
    return path.ok
      ? ok({ ...command, changes: { ...command.changes, path: String(path.value) } })
      : path;
  }
  return ok(command);
}
