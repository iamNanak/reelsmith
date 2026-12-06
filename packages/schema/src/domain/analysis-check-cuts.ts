import type { TranscriptWord } from './analysis.js';
import type { Cut } from './cut.js';
import { isInsideSpans } from './cut-spans.js';
import { formatPath, type PlanIssue } from './issues.js';
import type { TimeRange } from './time.js';

/** Cut edges closer than this to a kept word risk clipping its first or last sound. */
export const MIN_EDGE_GAP_MS = 120;

export interface CutsAgainstWordsInput {
  readonly cuts: readonly Cut[];
  /** The cuts merged with mergeCutRanges: what is really removed. */
  readonly spans: readonly TimeRange[];
  readonly words: readonly TranscriptWord[];
}

/**
 * CUT_SPLITS_WORD errors and CUT_TOO_TIGHT warnings, cut by cut. Both use the merged spans,
 * so touching or overlapping cuts that together remove a word are fine.
 */
export function checkCutsAgainstWords({ cuts, spans, words }: CutsAgainstWordsInput): PlanIssue[] {
  const split = words.filter((word) => isSplitBySpans(word, spans));
  const kept = words.filter((word) => !isInsideSpans(word.range, spans));
  return cuts.flatMap((cut, index) => [
    ...splitIssues({ cut, index, words: split }),
    ...tightIssues({ cut, index, words: kept, spans }),
  ]);
}

function isSplitBySpans(word: TranscriptWord, spans: readonly TimeRange[]): boolean {
  return spans.some((span) => overlaps(word, span)) && !isInsideSpans(word.range, spans);
}

interface CutContext {
  readonly cut: Cut;
  readonly index: number;
  readonly words: readonly TranscriptWord[];
}

interface TightContext extends CutContext {
  readonly spans: readonly TimeRange[];
}

function splitIssues({ cut, index, words }: CutContext): PlanIssue[] {
  return words
    .filter((word) => overlaps(word, cut.range))
    .map((word) => {
      const { startMs, endMs } = word.range;
      return {
        severity: 'error' as const,
        code: 'CUT_SPLITS_WORD',
        path: formatPath(['cuts', index, 'range']),
        message: `Cut "${cut.id}" (${msRange(cut.range)}) removes only part of the word "${word.text}" (${msRange(word.range)}).`,
        hint: `Move the cut edge to before ${String(startMs)} ms or after ${String(endMs)} ms so the whole word is kept or removed.`,
      };
    });
}

function tightIssues({ cut, index, words, spans }: TightContext): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const { startMs, endMs } = cut.range;
  const startIsEdge = !spans.some((span) => span.startMs < startMs && span.endMs >= startMs);
  const endIsEdge = !spans.some((span) => span.startMs <= endMs && span.endMs > endMs);
  const before = startIsEdge ? lastWordEndingBy(words, startMs) : undefined;
  if (before !== undefined && startMs - before.range.endMs < MIN_EDGE_GAP_MS) {
    issues.push(tight({ cut, index, word: before, edge: 'startMs' }));
  }
  const after = endIsEdge ? firstWordStartingFrom(words, endMs) : undefined;
  if (after !== undefined && after.range.startMs - endMs < MIN_EDGE_GAP_MS) {
    issues.push(tight({ cut, index, word: after, edge: 'endMs' }));
  }
  return issues;
}

interface TightEdge {
  readonly cut: Cut;
  readonly index: number;
  readonly word: TranscriptWord;
  readonly edge: 'startMs' | 'endMs';
}

function tight({ cut, index, word, edge }: TightEdge): PlanIssue {
  const gapMs =
    edge === 'startMs'
      ? cut.range.startMs - word.range.endMs
      : word.range.startMs - cut.range.endMs;
  const side = edge === 'startMs' ? 'starts' : 'ends';
  return {
    severity: 'warning',
    code: 'CUT_TOO_TIGHT',
    path: formatPath(['cuts', index, 'range', edge]),
    message: `Cut "${cut.id}" ${side} ${String(gapMs)} ms from the kept word "${word.text}" (${msRange(word.range)}); the word may sound clipped.`,
    hint: `Keep 120–200 ms of padding between a cut edge and the nearest kept word.`,
  };
}

function overlaps(word: TranscriptWord, range: TimeRange): boolean {
  return range.startMs < word.range.endMs && range.endMs > word.range.startMs;
}

function lastWordEndingBy(
  words: readonly TranscriptWord[],
  ms: number,
): TranscriptWord | undefined {
  return words
    .filter((word) => word.range.endMs <= ms)
    .reduce<TranscriptWord | undefined>(
      (best, word) => (best === undefined || word.range.endMs > best.range.endMs ? word : best),
      undefined,
    );
}

function firstWordStartingFrom(
  words: readonly TranscriptWord[],
  ms: number,
): TranscriptWord | undefined {
  return words
    .filter((word) => word.range.startMs >= ms)
    .reduce<TranscriptWord | undefined>(
      (best, word) => (best === undefined || word.range.startMs < best.range.startMs ? word : best),
      undefined,
    );
}

function msRange(range: TimeRange): string {
  return `${String(range.startMs)}–${String(range.endMs)} ms`;
}
