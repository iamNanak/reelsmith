import type { Cut, TimeRange, TranscriptWord } from '@reelsmith/schema';

/** Preferred room left between a cut edge and a kept word. */
export const CUT_PAD_MS = 150;
/** Never closer than this to a kept word (the schema warns below 120 ms). */
export const MIN_EDGE_MS = 120;
/** Shorter cuts add a visible jump for almost no time saved. */
export const MIN_CUT_MS = 200;
/** Clips shorter than this are analysed but never cut. */
export const MIN_CUTTABLE_MS = 2000;
/** Never suggest cuts that leave less than this (the schema's EMPTY_OUTPUT limit). */
const MIN_KEPT_MS = 1000;

export interface SuggestCutsInput {
  readonly words: readonly TranscriptWord[];
  /** From findDeadAir. */
  readonly deadAir: readonly TimeRange[];
  readonly durationMs: number;
  /** Extra stretches to treat like fillers, e.g. voiced gaps (off until spike D2 decides). */
  readonly extraFillers?: readonly TimeRange[];
}

type Reason = 'dead-air' | 'filler';

interface Proposal {
  readonly range: TimeRange;
  readonly reason: Reason;
}

/**
 * Proposes padded, sorted, non-overlapping cuts for dead air and fillers. Every edge is at
 * least 120 ms (ideally 150 ms) from a kept word and no cut removes part of a word, so a plan
 * made of these cuts passes checkPlanAgainstAnalysis without CUT_SPLITS_WORD or CUT_TOO_TIGHT.
 */
export function suggestCuts(input: SuggestCutsInput): Cut[] {
  const kept = input.words.filter((word) => !word.filler);
  if (input.durationMs < MIN_CUTTABLE_MS || kept.length === 0) {
    return [];
  }
  const fillerSpans = [...fillerRuns(input.words), ...(input.extraFillers ?? [])];
  const proposals = [
    ...input.deadAir.map((gap) => deadAirCut(gap, input.durationMs)),
    ...fillerSpans.map((span) => fillerCut({ span, kept, durationMs: input.durationMs })),
  ].filter((proposal): proposal is Proposal => proposal !== undefined);
  const merged = mergeProposals(proposals);
  const removed = merged.reduce((sum, { range }) => sum + range.endMs - range.startMs, 0);
  if (input.durationMs - removed < MIN_KEPT_MS) {
    return [];
  }
  return merged.map((proposal, k) => ({ id: `cut-${String(k + 1)}`, ...proposal }));
}

function deadAirCut(gap: TimeRange, durationMs: number): Proposal | undefined {
  const startMs = gap.startMs === 0 ? 0 : gap.startMs + CUT_PAD_MS;
  const endMs = gap.endMs >= durationMs ? durationMs : gap.endMs - CUT_PAD_MS;
  return endMs - startMs >= MIN_CUT_MS
    ? { range: { startMs, endMs }, reason: 'dead-air' }
    : undefined;
}

/** Consecutive filler words as one span each. */
function fillerRuns(words: readonly TranscriptWord[]): TimeRange[] {
  const runs: TimeRange[] = [];
  words.forEach((word, k) => {
    const last = runs.at(-1);
    if (!word.filler) {
      return;
    }
    if (last !== undefined && words[k - 1]?.filler === true) {
      last.endMs = word.range.endMs;
    } else {
      runs.push({ ...word.range });
    }
  });
  return runs;
}

interface FillerCutInput {
  readonly span: TimeRange;
  readonly kept: readonly TranscriptWord[];
  readonly durationMs: number;
}

/** Removes the span and the silence around it, keeping padding to the kept neighbours. */
function fillerCut({ span, kept, durationMs }: FillerCutInput): Proposal | undefined {
  const before = kept.findLast((word) => word.range.endMs <= span.startMs);
  const after = kept.find((word) => word.range.startMs >= span.endMs);
  const startMs =
    before === undefined
      ? 0
      : Math.max(
          before.range.endMs + MIN_EDGE_MS,
          Math.min(before.range.endMs + CUT_PAD_MS, span.startMs),
        );
  const endMs =
    after === undefined
      ? durationMs
      : Math.min(
          after.range.startMs - MIN_EDGE_MS,
          Math.max(after.range.startMs - CUT_PAD_MS, span.endMs),
        );
  const clean = startMs <= span.startMs && endMs >= span.endMs && !overlapsKept(span, kept);
  return clean && endMs - startMs >= MIN_CUT_MS
    ? { range: { startMs, endMs }, reason: 'filler' }
    : undefined;
}

function overlapsKept(span: TimeRange, kept: readonly TranscriptWord[]): boolean {
  return kept.some((word) => word.range.startMs < span.endMs && word.range.endMs > span.startMs);
}

/** Sorted; overlapping or touching proposals become one, a filler reason wins. */
function mergeProposals(proposals: readonly Proposal[]): Proposal[] {
  const sorted = [...proposals].sort((a, b) => a.range.startMs - b.range.startMs);
  const merged: Proposal[] = [];
  for (const proposal of sorted) {
    const last = merged.at(-1);
    if (last === undefined || proposal.range.startMs > last.range.endMs) {
      merged.push(proposal);
      continue;
    }
    merged[merged.length - 1] = {
      range: {
        startMs: last.range.startMs,
        endMs: Math.max(last.range.endMs, proposal.range.endMs),
      },
      reason: last.reason === 'filler' || proposal.reason === 'filler' ? 'filler' : 'dead-air',
    };
  }
  return merged;
}
