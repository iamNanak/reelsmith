import type { PlanIssue } from '@reelsmith/schema';

export const MAX_SHOWN_ISSUES = 20;

/** Errors first, then by path, then by code, so the same plan always reads the same way. */
export function sortIssues(issues: readonly PlanIssue[]): PlanIssue[] {
  return [...issues].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      compareText(a.path, b.path) ||
      compareText(a.code, b.code) ||
      compareText(a.message, b.message),
  );
}

/**
 * Text an agent can act on. Format (one issue per line, a hint indented under it):
 *
 *   2 errors, 1 warning.
 *   ERROR CUT_SPLITS_WORD at cuts[0].range.startMs: The cut starts inside "tells".
 *     hint: Start the cut at 1050 or later.
 *   WARNING PERSON_MASK_UNAVAILABLE at (whole plan): …
 *   …and 3 more
 */
export function formatIssues(issues: readonly PlanIssue[]): string {
  if (issues.length === 0) {
    return 'No problems found.';
  }
  const sorted = sortIssues(issues);
  const shown = sorted.slice(0, MAX_SHOWN_ISSUES).map(formatOne);
  const hidden = sorted.length - shown.length;
  const tail = hidden > 0 ? [`…and ${String(hidden)} more`] : [];
  return [summaryLine(sorted), ...shown, ...tail].join('\n');
}

function formatOne(issue: PlanIssue): string {
  const where = issue.path === '' ? '(whole plan)' : issue.path;
  const head = `${issue.severity.toUpperCase()} ${issue.code} at ${where}: ${issue.message}`;
  return issue.hint === undefined ? head : `${head}\n  hint: ${issue.hint}`;
}

function summaryLine(issues: readonly PlanIssue[]): string {
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.length - errors;
  return `${plural(errors, 'error')}, ${plural(warnings, 'warning')}.`;
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? '' : 's'}`;
}

function rank(issue: PlanIssue): number {
  return issue.severity === 'error' ? 0 : 1;
}

function compareText(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}
