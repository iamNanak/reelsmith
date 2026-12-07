import type { Analysis, TranscriptWord } from './analysis.js';
import type { WordAnchor } from './anchor.js';
import { applyReplacements } from './caption-replace.js';
import { mergeCutRanges } from './cut-spans.js';
import type { EditPlan } from './edit-plan.js';
import type { TimeRange } from './time.js';
import type { Timeline, TimelineSegment, TimelineWord } from './timeline.js';

/** The kept gaps between merged cuts, in order, each with its output start. */
function keptSegments(cuts: readonly TimeRange[], durationMs: number): TimelineSegment[] {
  const kept: TimeRange[] = [];
  let cursor = 0;
  for (const cut of cuts) {
    if (cut.startMs > cursor) kept.push({ startMs: cursor, endMs: cut.startMs });
    cursor = cut.endMs;
  }
  if (durationMs > cursor) kept.push({ startMs: cursor, endMs: durationMs });
  let outputStartMs = 0;
  return kept.map((span) => {
    const segment = { sourceStartMs: span.startMs, sourceEndMs: span.endMs, outputStartMs };
    outputStartMs += span.endMs - span.startMs;
    return segment;
  });
}

function findSegment(
  segments: readonly TimelineSegment[],
  range: TimeRange,
): TimelineSegment | undefined {
  return segments.find(
    (segment) => segment.sourceStartMs <= range.startMs && range.endMs <= segment.sourceEndMs,
  );
}

function shift(segment: TimelineSegment, sourceMs: number): number {
  return segment.outputStartMs + sourceMs - segment.sourceStartMs;
}

interface KeptWord {
  readonly word: TranscriptWord;
  readonly output: TimeRange;
}

function keptOnly(
  words: readonly TranscriptWord[],
  segments: readonly TimelineSegment[],
): KeptWord[] {
  return words.flatMap((word) => {
    const segment = findSegment(segments, word.range);
    if (segment === undefined) return [];
    const output = {
      startMs: shift(segment, word.range.startMs),
      endMs: shift(segment, word.range.endMs),
    };
    return [{ word, output }];
  });
}

/** Per word index: the dictionary text of a span's first word, and the head of joined words. */
function dictionary(captions: EditPlan['captions'], kept: readonly KeptWord[]) {
  const spans = applyReplacements({
    words: kept.map(({ word }) => word),
    rules: captions.replace,
    overridden: new Set(captions.overrides.map((o) => o.word)),
  });
  const heads = new Map(spans.map((span) => [span.words[0] ?? -1, span]));
  const joined = new Map(
    spans.flatMap((span) => span.words.slice(1).map((i) => [i, span.words[0] ?? i] as const)),
  );
  return { heads, joined };
}

function keptWords(
  plan: EditPlan,
  words: readonly TranscriptWord[],
  segments: readonly TimelineSegment[],
): TimelineWord[] {
  const kept = keptOnly(words, segments);
  const overrides = new Map(plan.captions.overrides.map((o) => [o.word, o.text]));
  const emphasis = new Set(plan.captions.emphasis);
  const { heads, joined } = dictionary(plan.captions, kept);
  return kept.map(({ word, output }) => {
    const head = heads.get(word.i);
    const text = overrides.get(word.i) ?? head?.text ?? word.text;
    const emphasized = (head?.words ?? [word.i]).some((i) => emphasis.has(i));
    const timelineWord = {
      i: word.i,
      text,
      emphasis: emphasized,
      source: { ...word.range },
      output,
    };
    const joinedTo = joined.get(word.i);
    return joinedTo === undefined ? timelineWord : { ...timelineWord, joinedTo };
  });
}

/**
 * Derives the OUTPUT timeline from the plan's cuts. Plan times are source-clip ms;
 * every package that needs output time goes through this one pure function.
 */
export function buildTimeline(plan: EditPlan, analysis: Analysis): Timeline {
  const sourceMs = analysis.media.durationMs;
  const cuts = mergeCutRanges(
    plan.cuts.map((cut) => cut.range),
    sourceMs,
  );
  const segments = keptSegments(cuts, sourceMs);
  const durationMs = segments.reduce((sum, s) => sum + s.sourceEndMs - s.sourceStartMs, 0);
  const words = keptWords(plan, analysis.transcript.words, segments);
  return { durationMs, segments, words };
}

/** Maps a source time to output time. Segment ends are inclusive. Undefined inside a cut or out of range. */
export function toOutputMs(timeline: Timeline, sourceMs: number): number | undefined {
  const segment = findSegment(timeline.segments, { startMs: sourceMs, endMs: sourceMs });
  return segment === undefined ? undefined : shift(segment, sourceMs);
}

/** Output range covering the kept words in the anchor; undefined when none are kept. */
export function resolveAnchor(timeline: Timeline, anchor: WordAnchor): TimeRange | undefined {
  const inside = timeline.words.filter(
    (word) => word.i >= anchor.startWord && word.i <= anchor.endWord,
  );
  const first = inside.at(0);
  const last = inside.at(-1);
  if (first === undefined || last === undefined) return undefined;
  return { startMs: first.output.startMs, endMs: last.output.endMs };
}
