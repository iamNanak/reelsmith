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

interface Typed {
  readonly path?: string | undefined;
  readonly extraPaths?: readonly string[] | undefined;
}

/** `path` and every `extraPaths` entry of one B-roll (or its changes), at `at.path`. */
function expandTyped<T extends Typed>(
  typed: T,
  where: { homeDir: string; at: string },
): Result<T, PlanIssue> {
  const path =
    typed.path === undefined
      ? ok(undefined)
      : expandPath(typed.path, { ...where, at: `${where.at}.path` });
  if (!path.ok) return path;
  const extras: string[] = [];
  for (const [n, extra] of (typed.extraPaths ?? []).entries()) {
    const one = expandPath(extra, { ...where, at: `${where.at}.extraPaths[${String(n)}]` });
    if (!one.ok) return one;
    extras.push(String(one.value));
  }
  return ok({
    ...typed,
    ...(typeof path.value === 'string' ? { path: path.value } : {}),
    ...(typed.extraPaths === undefined ? {} : { extraPaths: extras }),
  });
}

function expandOne(
  command: RevisionCommand,
  where: { homeDir: string; index: number },
): Result<RevisionCommand, PlanIssue> {
  const at = (field: string): string => `commands[${String(where.index)}].${field}`;
  if (command.op === 'add_broll') {
    const broll = expandTyped(command.broll, { homeDir: where.homeDir, at: at('broll') });
    return broll.ok ? ok({ ...command, broll: broll.value }) : broll;
  }
  if (command.op === 'update_broll') {
    const changes = expandTyped(command.changes, { homeDir: where.homeDir, at: at('changes') });
    return changes.ok ? ok({ ...command, changes: changes.value }) : changes;
  }
  return ok(command);
}
