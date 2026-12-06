import type { z } from 'zod';
import { closestKey } from './did-you-mean.js';
import { EditPlanSchema } from './edit-plan.js';
import { formatPath, type PlanIssue } from './issues.js';
import { collectSchemaKeys } from './schema-keys.js';

type ZodIssue = z.core.$ZodIssue;
type Path = readonly PropertyKey[];

const knownPlanKeys = collectSchemaKeys(EditPlanSchema);

type MissingKeyIssue = z.core.$ZodIssueInvalidType | z.core.$ZodIssueInvalidValue;

/**
 * A required key the input left out: zod reports invalid_type (or invalid_value for enums
 * and literals) with an undefined input. Needs `reportInput: true`, else `input` is absent.
 */
function isMissingKey(issue: ZodIssue): issue is MissingKeyIssue {
  return (
    (issue.code === 'invalid_type' || issue.code === 'invalid_value') &&
    issue.path.length > 0 &&
    'input' in issue &&
    issue.input === undefined
  );
}

/** Missing required keys, grouped by the formatted path of the object they belong to. */
function missingKeysByParent(issues: readonly ZodIssue[]): Map<string, string[]> {
  const byParent = new Map<string, string[]>();
  for (const issue of issues.filter(isMissingKey)) {
    const parent = formatPath(issue.path.slice(0, -1));
    const keys = byParent.get(parent) ?? [];
    keys.push(String(issue.path.at(-1)));
    byParent.set(parent, keys);
  }
  return byParent;
}

function unknownKeyHint(key: string, missingSiblings: readonly string[]): string {
  const missing = closestKey(key, missingSiblings);
  if (missing !== undefined) {
    return `Did you mean "${missing}"? It is required and missing.`;
  }
  const known = closestKey(key, knownPlanKeys);
  return known === undefined
    ? 'Unknown keys are not allowed; remove it or check the edit-plan schema.'
    : `Did you mean "${known}"?`;
}

function unknownKeyIssues(issue: z.core.$ZodIssueUnrecognizedKeys, missing: Map<string, string[]>) {
  const siblings = missing.get(formatPath(issue.path)) ?? [];
  return issue.keys.map((key): PlanIssue => ({
    severity: 'error',
    code: 'UNKNOWN_KEY',
    path: formatPath([...issue.path, key]),
    message: `Unknown key "${key}"`,
    hint: unknownKeyHint(key, siblings),
  }));
}

function expectedText(issue: MissingKeyIssue): string {
  if (issue.code === 'invalid_type') {
    return issue.expected;
  }
  return `one of ${issue.values.map((value) => JSON.stringify(value)).join(', ')}`;
}

function missingKeyIssue(issue: MissingKeyIssue): PlanIssue {
  const key = String(issue.path.at(-1));
  return {
    severity: 'error',
    code: 'MISSING_KEY',
    path: formatPath(issue.path),
    message: `Missing required key "${key}"`,
    hint: `Add "${key}" (expected ${expectedText(issue)}).`,
  };
}

function plainIssue(issue: ZodIssue, path: Path): PlanIssue {
  return {
    severity: 'error',
    code: issue.code.toUpperCase(),
    path: formatPath(path),
    message: issue.message,
  };
}

/**
 * Turns a zod validation error into plan issues an agent can act on.
 * Parse with `{ reportInput: true }` so missing keys come back as MISSING_KEY.
 */
export function issuesFromZod(error: z.ZodError): PlanIssue[] {
  const missing = missingKeysByParent(error.issues);
  return error.issues.flatMap((issue) => {
    if (issue.code === 'unrecognized_keys') {
      return unknownKeyIssues(issue, missing);
    }
    return isMissingKey(issue) ? [missingKeyIssue(issue)] : [plainIssue(issue, issue.path)];
  });
}
