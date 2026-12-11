import { err, ok, type PlanIssue, type Result } from '@reelsmith/schema';
import { resolveUserPath } from './resolve-user-path.js';

/**
 * First step of plan_edit. Agents send the plan either as an object or as a JSON string;
 * a string is parsed exactly once. Then `source.path` and every `broll[].path` get the same
 * treatment as any user path (quotes, file://, ~), so `~/Desktop/take1.mov` in a plan works.
 * Every bad path is reported at once.
 */
export function normalizePlanInput(input: unknown, homeDir: string): Result<unknown, PlanIssue[]> {
  const parsed = typeof input === 'string' ? parseJson(input) : ok(input);
  if (!parsed.ok) {
    return parsed;
  }
  const source = expandSourcePath(parsed.value, homeDir);
  const broll = expandBrollPaths(source.ok ? source.value : parsed.value, homeDir);
  const issues = [...(source.ok ? [] : source.error), ...(broll.ok ? [] : broll.error)];
  if (issues.length > 0) return err(issues);
  return broll;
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
  if (!isRecord(plan) || !isRecord(plan['source'])) {
    return ok(plan);
  }
  const path = expandPath(plan['source']['path'], { homeDir, at: 'source.path' });
  if (!path.ok) return err([path.error]);
  return ok({ ...plan, source: { ...plan['source'], path: path.value } });
}

/** `broll[i].path` like source.path (decision 0014); issues at `broll[i].path`. */
function expandBrollPaths(plan: unknown, homeDir: string): Result<unknown, PlanIssue[]> {
  if (!isRecord(plan) || !Array.isArray(plan['broll'])) {
    return ok(plan);
  }
  const issues: PlanIssue[] = [];
  const broll = plan['broll'].map((item: unknown, i) => {
    if (!isRecord(item)) return item;
    const path = expandPath(item['path'], { homeDir, at: `broll[${String(i)}].path` });
    if (!path.ok) issues.push(path.error);
    const extras = expandExtras(item['extraPaths'], { homeDir, at: `broll[${String(i)}]` });
    if (!extras.ok) issues.push(extras.error);
    return {
      ...item,
      ...(path.ok ? { path: path.value } : {}),
      ...(extras.ok && extras.value !== undefined ? { extraPaths: extras.value } : {}),
    };
  });
  return issues.length > 0 ? err(issues) : ok({ ...plan, broll });
}

/** A sandwich's or grid's extra pictures, like `path`; anything but an array is left to the schema. */
function expandExtras(
  raw: unknown,
  where: { homeDir: string; at: string },
): Result<unknown[] | undefined, PlanIssue> {
  if (!Array.isArray(raw)) return ok(undefined);
  const out: unknown[] = [];
  for (const [n, extra] of raw.entries()) {
    const one = expandPath(extra, { ...where, at: `${where.at}.extraPaths[${String(n)}]` });
    if (!one.ok) return one;
    out.push(one.value);
  }
  return ok(out);
}

/** A path that is not a string is left for the schema to report. */
export function expandPath(
  raw: unknown,
  where: { homeDir: string; at: string },
): Result<unknown, PlanIssue> {
  if (typeof raw !== 'string') return ok(raw);
  const resolved = resolveUserPath(raw, where.homeDir);
  if (resolved.ok) return resolved;
  const { code, message, hint } = resolved.error;
  const issue: PlanIssue = { severity: 'error', code, path: where.at, message };
  return err(hint === undefined ? issue : { ...issue, hint });
}

function isRecord(value: unknown): value is Record<string, unknown> {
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
