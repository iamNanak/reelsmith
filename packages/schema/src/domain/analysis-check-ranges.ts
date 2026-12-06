import type { Cut } from './cut.js';
import { mergeCutRanges } from './cut-spans.js';
import { formatPath, type PlanIssue } from './issues.js';

/** The shortest output worth rendering. */
export const MIN_OUTPUT_MS = 1000;

export interface CutRangesInput {
  readonly cuts: readonly Cut[];
  readonly durationMs: number;
}

/** OUT_OF_RANGE for cuts past the clip end, EMPTY_OUTPUT when almost nothing is kept. */
export function checkCutRanges({ cuts, durationMs }: CutRangesInput): PlanIssue[] {
  const issues: PlanIssue[] = [];
  cuts.forEach((cut, index) => {
    if (cut.range.endMs > durationMs) {
      issues.push(outOfRange(cut, index, durationMs));
    }
  });
  const keptMs = durationMs - removedMs(cuts, durationMs);
  if (keptMs < MIN_OUTPUT_MS) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_OUTPUT',
      path: 'cuts',
      message: `The cuts leave only ${String(keptMs)} ms of footage; at least ${String(MIN_OUTPUT_MS)} ms is needed.`,
      hint: 'Remove or shorten some cuts so more of the clip is kept.',
    });
  }
  return issues;
}

function outOfRange(cut: Cut, index: number, durationMs: number): PlanIssue {
  return {
    severity: 'error',
    code: 'OUT_OF_RANGE',
    path: formatPath(['cuts', index, 'range', 'endMs']),
    message: `Cut "${cut.id}" ends at ${String(cut.range.endMs)} ms, after the clip ends at ${String(durationMs)} ms.`,
    hint: `Set endMs to ${String(durationMs)} or less.`,
  };
}

/** Total time removed, after clamping to the clip and merging overlapping or touching cuts. */
function removedMs(cuts: readonly Cut[], durationMs: number): number {
  return mergeCutRanges(
    cuts.map((cut) => cut.range),
    durationMs,
  ).reduce((total, span) => total + span.endMs - span.startMs, 0);
}
