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
}

interface Timed {
  readonly run: Run;
  readonly startMs: number;
  readonly endMs: number;
}

/** Consecutive units of the same segment, in output order; gap units (no segment) are left out. */
function runsOf(input: TranslationCuesInput): Run[] {
  const sorted = sortSegments(input.segments);
  const units = buildCaptionUnits(input.words, segmentBoundaries(sorted));
  const runs: Run[] = [];
  for (const unit of units) {
    const index = segmentIndexOf(sorted, Math.min(...unit.words));
    const segment = index === undefined ? undefined : sorted[index];
    if (segment === undefined) continue;
    const last = runs.at(-1);
    if (last?.segment === segment) last.units.push(unit);
    else runs.push({ segment, planIndex: input.segments.indexOf(segment), units: [unit] });
  }
  return runs;
}

/**
 * Start = first frame showing the segment's first kept unit; end = its last unit's highlight end,
 * never past the next cue's start. Then the same 833 ms growth as the spoken cues, into silence
 * only. A cue longer than 7 s is kept whole (it gets a warning instead).
 */
function timesOf(runs: readonly Run[], input: TranslationCuesInput): Timed[] {
  const starts = runs.map((run) => shownAtMs(input.rate, run.units[0]?.startMs ?? 0));
  return runs.map((run, index) => {
    const startMs = starts[index] ?? 0;
    const next = runs[index + 1]?.units[0]?.startMs ?? Infinity;
    const rawEnd = Math.min(run.units.at(-1)?.highlightEndMs ?? 0, next);
    const limit = Math.min(starts[index + 1] ?? input.durationMs, input.durationMs);
    const grown = Math.min(startMs + MIN_CUE_MS, limit);
    const endMs = Math.min(Math.max(shownAtMs(input.rate, rawEnd), grown), limit);
    return { run, startMs, endMs };
  });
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
  for (const timed of timesOf(runsOf(input), input)) {
    const text = tidyText(timed.run.segment.text);
    const lines = wrap(text);
    cues.push({ startMs: timed.startMs, endMs: timed.endMs, lines });
    if (isLong(timed, text, lines)) warnings.push(cueLong(timed, text));
  }
  return { cues, warnings };
}
