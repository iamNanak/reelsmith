/**
 * A problem found in a plan, written so an AI agent can fix it without guessing.
 * Errors block rendering; warnings are reported and the render goes ahead.
 */
export interface PlanIssue {
  readonly severity: 'error' | 'warning';
  /** Stable machine code, e.g. UNKNOWN_KEY, CUTS_OVERLAP, CUT_SPLITS_WORD. */
  readonly code: string;
  /** Where in the plan, e.g. "cuts[1].range.startMs"; "" for the whole plan. */
  readonly path: string;
  readonly message: string;
  readonly hint?: string;
}

/** Formats a path like ["cuts", 1, "range"] as "cuts[1].range". */
export function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((text, part) => {
    if (typeof part === 'number') {
      return `${text}[${String(part)}]`;
    }
    return text === '' ? String(part) : `${text}.${String(part)}`;
  }, '');
}

export function hasErrors(issues: readonly PlanIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}
