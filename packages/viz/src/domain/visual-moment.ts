/** What kind of thing the speaker said that a visual could show. */
export type MomentKind =
  | 'steps'
  | 'years'
  | 'change'
  | 'comparison'
  | 'route'
  | 'percent'
  | 'multiplier'
  | 'number'
  | 'place';

/** A candidate span for a visual, found by plain heuristics over the transcript. */
export interface VisualMoment {
  /** Transcript word indexes (TranscriptWord.i), inclusive: use them as the visual's anchor. */
  readonly startWord: number;
  readonly endWord: number;
  readonly kind: MomentKind;
  /** The template that usually fits; the agent decides. */
  readonly template: string;
  /** The words of the span as spoken. */
  readonly text: string;
  /** Why this span was picked, for the agent. */
  readonly reason: string;
  /** Numbers read from the span, in order (never invented). */
  readonly numbers?: readonly number[];
  /** Places named in the span, in order. */
  readonly places?: readonly string[];
}

/** A moment found at array positions, before it is mapped back to transcript indexes. */
export interface FoundMoment {
  readonly kind: MomentKind;
  readonly template: string;
  readonly start: number;
  readonly end: number;
  readonly reason: string;
  readonly numbers?: readonly number[];
  readonly places?: readonly string[];
}

/** When two moments overlap, the one earlier in this list wins. */
const MOMENT_PRIORITY: readonly MomentKind[] = [
  'steps',
  'years',
  'change',
  'comparison',
  'route',
  'percent',
  'multiplier',
  'number',
  'place',
];

/** Keeps the most specific moment wherever moments overlap, in transcript order. */
export function resolveOverlaps(found: readonly FoundMoment[]): FoundMoment[] {
  const ranked = [...found].sort(
    (a, b) =>
      MOMENT_PRIORITY.indexOf(a.kind) - MOMENT_PRIORITY.indexOf(b.kind) || a.start - b.start,
  );
  const kept: FoundMoment[] = [];
  for (const moment of ranked) {
    const clash = kept.some((k) => moment.start <= k.end && k.start <= moment.end);
    if (!clash) kept.push(moment);
  }
  return kept.sort((a, b) => a.start - b.start);
}
