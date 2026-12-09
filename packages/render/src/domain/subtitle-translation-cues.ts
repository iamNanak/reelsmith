import type { FrameRate, PlanIssue, TimelineWord } from '@reelsmith/schema';
import { shownAtMs } from './caption-frame.js';
import {
  segmentBoundaries,
  segmentIndexOf,
  sortSegments,
  type TranslationSegment,
} from './caption-segments.js';
import { buildCaptionUnits, type CaptionUnit } from './caption-units.js';
import { graphemeCount } from './scripts.js';
import {
  MAX_CUE_MS,
  MAX_LINE_GRAPHEMES,
  MIN_CUE_MS,
  tidyText,
  type SubtitleCue,
} from './subtitle-cues.js';

export interface TranslationCuesInput {
  /** Kept timeline words, in output time (`buildTimeline(...).words`). */
  readonly words: readonly TimelineWord[];
  /** `captions.translation.segments` in plan order (warnings name these indexes). */
  readonly segments: readonly TranslationSegment[];
  readonly rate: FrameRate;
  /** The finished reel's length: no cue grows past it. */
  readonly durationMs: number;
}

export interface TranslationCues {
  readonly cues: SubtitleCue[];
  /** `SUBTITLE_CUE_LONG` per segment over 7 s or over two lines of 42 graphemes. */
  readonly warnings: PlanIssue[];
}

/** A segment's kept units, with its position in the plan. */
interface Run {
  readonly segment: TranslationSegment;
  readonly planIndex: number;
  readonly units: CaptionUnit[];
  /** Start of the first kept unit after the run (a gap's or the next segment's), if any. */
  nextStartMs: number | undefined;
}

interface Timed {
  readonly run: Run;
  /** The segment's text, whitespace collapsed (joined texts after a merge). */
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
}

/** Consecutive units of the same segment, in output order; gap units (no segment) are left out. */
function runsOf(input: TranslationCuesInput): Run[] {
  const sorted = sortSegments(input.segments);
  const units = buildCaptionUnits(input.words, segmentBoundaries(sorted));
  const runs: Run[] = [];
  for (const [position, unit] of units.entries()) {
    const index = segmentIndexOf(sorted, Math.min(...unit.words));
    const segment = index === undefined ? undefined : sorted[index];
    if (segment === undefined) continue;
    const nextStartMs = units[position + 1]?.startMs;
    const last = runs.at(-1);
    if (last?.segment === segment) {
      last.units.push(unit);
      last.nextStartMs = nextStartMs;
    } else
      runs.push({
        segment,
        planIndex: input.segments.indexOf(segment),
        units: [unit],
        nextStartMs,
      });
  }
  return runs;
}

/**
 * Start = first frame showing the segment's first kept unit; end = its last unit's highlight end.
 * Then the same 833 ms growth as the spoken cues, into silence only: never past the first kept
 * word after the segment (translated or not) or the reel end. A cue longer than 7 s is kept whole
 * (it gets a warning instead).
 */
function timeOf(run: Run, input: TranslationCuesInput): Timed {
  const startMs = shownAtMs(input.rate, run.units[0]?.startMs ?? 0);
  const next = run.nextStartMs;
  const rawEnd = Math.min(run.units.at(-1)?.highlightEndMs ?? 0, next ?? Infinity);
  const after = next === undefined ? input.durationMs : shownAtMs(input.rate, next);
  const limit = Math.min(after, input.durationMs);
  const grown = Math.min(startMs + MIN_CUE_MS, limit);
  const endMs = Math.min(Math.max(shownAtMs(input.rate, rawEnd), grown), limit);
  return { run, text: tidyText(run.segment.text), startMs, endMs };
}

/**
 * A cue that would show for zero frames or start on the frame of the cue before it (a segment of
 * one word shorter than a frame) joins the cue before it, texts joined. A first cue with nothing
 * before it is pushed to end on the next frame instead. Never a zero-length or out-of-order cue.
 */
function mergeDegenerate(timed: readonly Timed[], rate: FrameRate): Timed[] {
  const merged: Timed[] = [];
  for (const cue of timed) {
    const previous = merged.at(-1);
    const bad = cue.endMs <= cue.startMs || (previous && cue.startMs <= previous.startMs);
    if (previous !== undefined && bad) {
      const endMs = Math.max(previous.endMs, cue.endMs);
      merged[merged.length - 1] = { ...previous, text: `${previous.text} ${cue.text}`, endMs };
    } else if (bad) merged.push({ ...cue, endMs: shownAtMs(rate, cue.startMs + 1) });
    else merged.push(cue);
  }
  return merged;
}

/** Greedy wrap at spaces into lines of at most 42 graphemes; a longer word stays whole. */
function wrap(text: string): string[] {
  const lines: string[] = [];
  for (const token of text.split(' ')) {
    const last = lines.at(-1);
    const joined = last === undefined ? token : `${last} ${token}`;
    if (last !== undefined && graphemeCount(joined) <= MAX_LINE_GRAPHEMES) {
      lines[lines.length - 1] = joined;
    } else lines.push(token);
  }
  return lines;
}

function cueLong(timed: Timed, text: string): PlanIssue {
  const { segment, planIndex } = timed.run;
  const seconds = ((timed.endMs - timed.startMs) / 1000).toFixed(1);
  return {
    severity: 'warning',
    code: 'SUBTITLE_CUE_LONG',
    path: `captions.translation.segments[${String(planIndex)}]`,
    message: `The translation segment from word ${String(segment.startWord)} makes a subtitle of ${seconds} s and ${String(graphemeCount(text))} characters (limits: 7 s, two lines of 42). It is written whole.`,
    hint: 'Shorten the translated text, or split the segment into two with revise (set_caption_translation).',
  };
}

function isLong(timed: Timed, text: string, lines: readonly string[]): boolean {
  const tooLong = timed.endMs - timed.startMs > MAX_CUE_MS;
  return tooLong || lines.length > 2 || graphemeCount(text) > 2 * MAX_LINE_GRAPHEMES;
}

/**
 * Subtitle cues for the translation file: one cue per segment that keeps a word, lined up with
 * the spoken cues (which break at the same boundaries). Fully cut segments and gaps get no cue.
 * The text is the agent's, whitespace collapsed and wrapped, never upper-cased and never split
 * by time (splitting a translation by time would guess which words go where).
 */
export function buildTranslationCues(input: TranslationCuesInput): TranslationCues {
  const cues: SubtitleCue[] = [];
  const warnings: PlanIssue[] = [];
  const timed = runsOf(input).map((run) => timeOf(run, input));
  for (const cue of mergeDegenerate(timed, input.rate)) {
    const { text } = cue;
    const lines = wrap(text);
    cues.push({ startMs: cue.startMs, endMs: cue.endMs, lines });
    if (isLong(cue, text, lines)) warnings.push(cueLong(cue, text));
  }
  return { cues, warnings };
}
