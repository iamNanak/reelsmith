// No clipped words: every word that survives the cuts keeps 120 ms of air before the next cut edge.
import {
  buildTimeline,
  type Analysis,
  type EditPlan,
  type TimelineSegment,
} from '@reelsmith/schema';
import { verdict, type CheckResult } from './check-result.js';

/** Same rule as the plan checker's CUT_TOO_TIGHT warning, but a hard gate for golden clips. */
const MIN_CUT_GAP_MS = 120;

export interface ClippedWord {
  readonly i: number;
  readonly text: string;
  /** Distance from the word to the nearest cut edge in its kept segment. */
  readonly gapMs: number;
}

/** Gap from the word to the cut edges of its segment; the clip's own start and end are not cuts. */
function gapToCut(
  word: { startMs: number; endMs: number },
  segment: TimelineSegment,
  sourceMs: number,
): number {
  const before = segment.sourceStartMs > 0 ? word.startMs - segment.sourceStartMs : Infinity;
  const after = segment.sourceEndMs < sourceMs ? segment.sourceEndMs - word.endMs : Infinity;
  return Math.min(before, after);
}

export function findClippedWords(plan: EditPlan, analysis: Analysis): ClippedWord[] {
  const timeline = buildTimeline(plan, analysis);
  const sourceMs = analysis.media.durationMs;
  return timeline.words.flatMap((word) => {
    const segment = timeline.segments.find(
      (s) => s.sourceStartMs <= word.source.startMs && word.source.endMs <= s.sourceEndMs,
    );
    if (segment === undefined) return [];
    const gapMs = gapToCut(word.source, segment, sourceMs);
    return gapMs < MIN_CUT_GAP_MS ? [{ i: word.i, text: word.text, gapMs }] : [];
  });
}

export function checkNoClippedWords(plan: EditPlan, analysis: Analysis): CheckResult {
  const clipped = findClippedWords(plan, analysis);
  const listed = clipped
    .slice(0, 5)
    .map((word) => `"${word.text}" (word ${String(word.i)}, ${String(word.gapMs)} ms)`)
    .join(', ');
  const detail =
    clipped.length === 0
      ? `every kept word is at least ${String(MIN_CUT_GAP_MS)} ms from a cut`
      : `${String(clipped.length)} kept words are closer than ${String(MIN_CUT_GAP_MS)} ms to a cut: ${listed}`;
  return verdict('no-clipped-words', {
    pass: clipped.length === 0,
    detail,
    metrics: { clipped: clipped.length },
  });
}
