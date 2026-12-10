import type { Cut, TimeRange, TranscriptWord } from '@reelsmith/schema';
import { findRetakes } from './retakes.js';

/** Preferred room left between a cut edge and a kept word. */
const CUT_PAD_MS = 150;
/** Never closer than this to a kept word (the schema warns below 120 ms). */
const MIN_EDGE_MS = 120;
/** Shorter cuts add a visible jump for almost no time saved. */
const MIN_CUT_MS = 200;
/** Clips shorter than this are analysed but never cut. */
const MIN_CUTTABLE_MS = 2000;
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

type Reason = 'dead-air' | 'filler' | 'retake';

/** When proposals merge, the higher reason names the cut. */
const REASON_RANK: Record<Reason, number> = { 'dead-air': 0, filler: 1, retake: 2 };

interface Proposal {
  readonly range: TimeRange;
  readonly reason: Reason;
}

/**
 * Proposes padded, sorted, non-overlapping cuts for dead air, fillers and retakes (the earlier
 * take of a phrase said twice in a row, fillers between the takes ignored). Every edge is at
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
    ...fillerSpans.map((span) =>
      paddedCut({ span, kept, durationMs: input.durationMs, reason: 'filler' }),
    ),
    ...retakeCuts(input.words, input.durationMs),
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

/**
 * Each earlier take, with any fillers trailing it, as a padded cut. Padding is kept to every
 * word outside the take, fillers included, so no edge lands inside a word.
 */
function retakeCuts(
  words: readonly TranscriptWord[],
  durationMs: number,
): (Proposal | undefined)[] {
  const kept = words.filter((word) => !word.filler);
  return findRetakes(kept).map(({ fromIndex, toIndex }) => {
    const lastIndex = (kept.find((word) => word.i > toIndex)?.i ?? Infinity) - 1;
    const take = words.filter((word) => word.i >= fromIndex && word.i <= lastIndex);
    const span = {
      startMs: take[0]?.range.startMs ?? 0,
      endMs: Math.max(...take.map((word) => word.range.endMs)),
    };
    const others = words.filter((word) => word.i < fromIndex || word.i > lastIndex);
    return paddedCut({ span, kept: others, durationMs, reason: 'retake' });
  });
}

interface PaddedCutInput {
  readonly span: TimeRange;
  readonly kept: readonly TranscriptWord[];
  readonly durationMs: number;
  readonly reason: Reason;
}

/** Removes the span and the silence around it, keeping padding to the kept neighbours. */
function paddedCut({ span, kept, durationMs, reason }: PaddedCutInput): Proposal | undefined {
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
  return clean && endMs - startMs >= MIN_CUT_MS ? { range: { startMs, endMs }, reason } : undefined;
}

function overlapsKept(span: TimeRange, kept: readonly TranscriptWord[]): boolean {
  return kept.some((word) => word.range.startMs < span.endMs && word.range.endMs > span.startMs);
}

/** Sorted; overlapping or touching proposals become one, named by the higher-ranked reason. */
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
      reason:
        REASON_RANK[proposal.reason] > REASON_RANK[last.reason] ? proposal.reason : last.reason,
    };
  }
  return merged;
}
