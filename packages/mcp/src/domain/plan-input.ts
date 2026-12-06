import { err, ok, type PlanIssue, type Result } from '@reelsmith/schema';
import { resolveUserPath } from './resolve-user-path.js';

/**
 * First step of plan_edit. Agents send the plan either as an object or as a JSON string;
 * a string is parsed exactly once. Then `source.path` gets the same treatment as any user
 * path (quotes, file://, ~), so `~/Desktop/take1.mov` in a plan works.
 */
export function normalizePlanInput(input: unknown, homeDir: string): Result<unknown, PlanIssue[]> {
  const parsed = typeof input === 'string' ? parseJson(input) : ok(input);
  if (!parsed.ok) {
    return parsed;
  }
  return expandSourcePath(parsed.value, homeDir);
}

function parseJson(text: string): Result<unknown, PlanIssue[]> {
  try {
    return ok(JSON.parse(text) as unknown);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return err([notJsonIssue(text, message)]);
  }
}

function notJsonIssue(text: string, reason: string): PlanIssue {
  const position = errorPosition(text, reason);
  const { line, column } = lineAndColumn(text, position);
  const near = JSON.stringify(text.slice(Math.max(0, position - 20), position + 20));
  return {
    severity: 'error',
    code: 'PLAN_NOT_JSON',
    path: '',
    message: `The plan is not valid JSON at line ${String(line)}, column ${String(column)} (character ${String(position)}), near ${near}: ${reason}`,
    hint: 'Send the plan as a JSON object (not a string), or fix the JSON at that spot. A common cause is a trailing comma or a comment.',
  };
}

/** V8 reports "at position N" for most errors and nothing for "Unexpected end". */
function errorPosition(text: string, reason: string): number {
  const match = /position (\d+)/.exec(reason);
  return match?.[1] === undefined ? text.length : Number(match[1]);
}

export function lineAndColumn(text: string, position: number): { line: number; column: number } {
  const before = text.slice(0, position).split('\n');
  return { line: before.length, column: (before.at(-1)?.length ?? 0) + 1 };
}

function expandSourcePath(plan: unknown, homeDir: string): Result<unknown, PlanIssue[]> {
  if (!isRecord(plan) || !isRecord(plan['source']) || typeof plan['source']['path'] !== 'string') {
    return ok(plan);
  }
  const resolved = resolveUserPath(plan['source']['path'], homeDir);
  if (!resolved.ok) {
    const { code, message, hint } = resolved.error;
    const issue: PlanIssue = { severity: 'error', code, path: 'source.path', message };
    return err([hint === undefined ? issue : { ...issue, hint }]);
  }
  return ok({ ...plan, source: { ...plan['source'], path: resolved.value } });
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** JSON with object keys sorted at every level, so equal plans hash equally. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (!isRecord(value)) {
    return value;
  }
  const entries = Object.keys(value)
    .sort()
    .filter((key) => value[key] !== undefined)
    .map((key) => [key, sortKeys(value[key])] as const);
  return Object.fromEntries(entries);
}
