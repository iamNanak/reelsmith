import type { Cut, TimeRange, TranscriptWord } from '@reelsmith/schema';
import { findBestTakes, type TakeGroup } from './best-takes.js';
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
  /** findBestTakes, when the caller already has them (or none, for a long source). */
  readonly takes?: readonly TakeGroup[];
}

type Reason = Cut['reason'];

/** When proposals merge, the higher reason names the cut. */
const REASON_RANK: Record<Reason, number> = { 'dead-air': 0, filler: 1, retake: 2, manual: 3 };

export interface CutProposal {
  readonly range: TimeRange;
  readonly reason: Reason;
}
type Proposal = CutProposal;

/**
 * Proposes padded, sorted, non-overlapping cuts for dead air, fillers and retakes (the earlier
 * take of a phrase said twice in a row, fillers between the takes ignored, and every take but the
 * best of a sentence said again anywhere in the clip). Every edge is at least 120 ms (ideally
 * 150 ms) from a kept word and no cut removes part of a word, so a plan made of these cuts passes
 * checkPlanAgainstAnalysis without CUT_SPLITS_WORD or CUT_TOO_TIGHT.
 */
export function suggestCuts(input: SuggestCutsInput): Cut[] {
  return finishCuts(cutProposals(input), input.durationMs);
}

/** The proposals behind suggestCuts, before merging, so later stages can add their own. */
export function cutProposals(input: SuggestCutsInput): CutProposal[] {
  const kept = input.words.filter((word) => !word.filler);
  if (input.durationMs < MIN_CUTTABLE_MS || kept.length === 0) {
    return [];
  }
  const fillerSpans = [...fillerRuns(input.words), ...(input.extraFillers ?? [])];
  return [
    ...input.deadAir.map((gap) => deadAirCut(gap, input.durationMs)),
    ...fillerSpans.map((span) =>
      paddedCut({ span, kept, durationMs: input.durationMs, reason: 'filler' }),
    ),
    ...retakeCuts(input),
  ].filter((proposal): proposal is Proposal => proposal !== undefined);
}

/** Merged, numbered cuts; none when they would leave less than a second. */
export function finishCuts(proposals: readonly CutProposal[], durationMs: number): Cut[] {
  if (durationMs < MIN_CUTTABLE_MS) return [];
  const merged = mergeProposals(proposals);
  const removed = merged.reduce((sum, { range }) => sum + range.endMs - range.startMs, 0);
  if (durationMs - removed < MIN_KEPT_MS) {
    return [];
  }
  return merged.map(({ range, reason }, k) => ({ id: `cut-${String(k + 1)}`, range, reason }));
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

/** The earlier take of each immediate repeat, and every take but the kept one of a sentence. */
function retakeCuts(input: SuggestCutsInput): (Proposal | undefined)[] {
  const { words, durationMs } = input;
  const kept = words.filter((word) => !word.filler);
  const dropped = (input.takes ?? findBestTakes(words)).flatMap((group) =>
    group.attempts.filter((_, k) => k !== group.keep),
  );
  return [...findRetakes(kept), ...dropped].map((take) => takeCut({ take, words, durationMs }));
}

interface TakeCutInput {
  readonly take: { readonly fromIndex: number; readonly toIndex: number };
  readonly words: readonly TranscriptWord[];
  readonly durationMs: number;
}

/**
 * A take, with any fillers trailing it, as a padded cut. Padding is kept to every word outside
 * the take, fillers included, so no edge lands inside a word.
 */
function takeCut({ take, words, durationMs }: TakeCutInput): Proposal | undefined {
  const { fromIndex, toIndex } = take;
  const next = words.find((word) => word.i > toIndex && !word.filler);
  const lastIndex = (next?.i ?? Infinity) - 1;
  const inside = words.filter((word) => word.i >= fromIndex && word.i <= lastIndex);
  const span = {
    startMs: inside[0]?.range.startMs ?? 0,
    endMs: Math.max(...inside.map((word) => word.range.endMs)),
  };
  const others = words.filter((word) => word.i < fromIndex || word.i > lastIndex);
  return paddedCut({ span, kept: others, durationMs, reason: 'retake' });
}

/**
 * Dropped best takes too tight to pad: whisper butts them against the next word. Only for a
 * caller that sets the edges from the voice afterwards; cut midway, never into a word.
 */
export function tightTakeCuts(
  words: readonly TranscriptWord[],
  groups: readonly TakeGroup[],
): CutProposal[] {
  return groups
    .flatMap((group) => group.attempts.filter((_, k) => k !== group.keep))
    .filter((take) => takeCut({ take, words, durationMs: Infinity }) === undefined)
    .map((take) => {
      const span = { startMs: take.range.startMs, endMs: take.range.endMs };
      const others = words.filter((word) => word.i < take.fromIndex || word.i > take.toIndex);
      return tightCut(span, others);
    })
    .filter((proposal): proposal is Proposal => proposal !== undefined);
}

function tightCut(span: TimeRange, kept: readonly TranscriptWord[]): Proposal | undefined {
  if (overlapsKept(span, kept)) return undefined;
  const before = kept.findLast((word) => word.range.endMs <= span.startMs);
  const after = kept.find((word) => word.range.startMs >= span.endMs);
  const startMs = before === undefined ? 0 : Math.round((before.range.endMs + span.startMs) / 2);
  const endMs =
    after === undefined ? span.endMs : Math.round((span.endMs + after.range.startMs) / 2);
  return endMs - startMs >= MIN_CUT_MS
    ? { range: { startMs, endMs }, reason: 'retake' }
    : undefined;
}

export interface PaddedCutInput {
  readonly span: TimeRange;
  readonly kept: readonly TranscriptWord[];
  readonly durationMs: number;
  readonly reason: Reason;
}

/** Removes the span and the silence around it, keeping padding to the kept neighbours. */
export function paddedCut({
  span,
  kept,
  durationMs,
  reason,
}: PaddedCutInput): Proposal | undefined {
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

/** What the cuts keep of the clip, in order. */
export function keptRanges(cuts: readonly Cut[], durationMs: number): TimeRange[] {
  const kept: TimeRange[] = [];
  let at = 0;
  for (const { range } of [...cuts].sort((a, b) => a.range.startMs - b.range.startMs)) {
    if (range.startMs > at) kept.push({ startMs: at, endMs: range.startMs });
    at = Math.max(at, range.endMs);
  }
  if (at < durationMs) kept.push({ startMs: at, endMs: durationMs });
  return kept;
}
