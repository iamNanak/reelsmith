import type { FrameRate, TimelineWord } from '@reelsmith/schema';
import { shownAtMs } from './caption-frame.js';
import { crossesBoundary } from './caption-segments.js';
import { SENTENCE_END } from './caption-pages.js';
import { PAUSE_MS, buildCaptionUnits, type CaptionUnit } from './caption-units.js';
import { graphemeCount } from './scripts.js';

/** One subtitle: text only (no fonts, no pixels), times in OUTPUT ms snapped to video frames. */
export interface SubtitleCue {
  readonly startMs: number;
  readonly endMs: number;
  readonly lines: readonly string[];
}

export const MAX_LINE_GRAPHEMES = 42;
export const MAX_CUE_MS = 7000;
/** 5/6 s: the shortest a cue stays on screen when there is silence to grow into. */
export const MIN_CUE_MS = 833;

/** A cue while it is being built: its units, snapped times and finished lines. */
interface Draft {
  readonly units: readonly CaptionUnit[];
  readonly startMs: number;
  readonly endMs: number;
}

/** Agent-written text can hold line breaks or runs of spaces; a cue must not (a blank line ends it). */
export const tidyText = (text: string): string => text.replace(/\s+/gu, ' ').trim();
const tidy = (unit: CaptionUnit): CaptionUnit => ({ ...unit, text: tidyText(unit.text) });

const textOf = (units: readonly CaptionUnit[]): string => units.map((u) => u.text).join(' ');
const width = (text: string): number => graphemeCount(text);

/** The two-line split at a boundary, with how uneven it is; undefined when a line is too long. */
function twoLines(units: readonly CaptionUnit[], at: number) {
  const lines = [textOf(units.slice(0, at)), textOf(units.slice(at))];
  const [a, b] = [width(lines[0] ?? ''), width(lines[1] ?? '')];
  const fits = a <= MAX_LINE_GRAPHEMES && b <= MAX_LINE_GRAPHEMES;
  return fits ? { lines, gap: Math.abs(a - b) } : undefined;
}

/**
 * One line when it fits, else two lines split at the unit boundary that balances them best.
 * Undefined when no split keeps both lines within the limit. A lone unit is always one line
 * (a long URL is never split mid-word).
 */
function breakLines(units: readonly CaptionUnit[]): string[] | undefined {
  const whole = textOf(units);
  if (units.length === 1 || width(whole) <= MAX_LINE_GRAPHEMES) return [whole];
  let best: { lines: string[]; gap: number } | undefined;
  for (let at = 1; at < units.length; at += 1) {
    const candidate = twoLines(units, at);
    if (candidate !== undefined && (best === undefined || candidate.gap < best.gap))
      best = candidate;
  }
  return best?.lines;
}

function startsNewCue(current: readonly CaptionUnit[], unit: CaptionUnit): boolean {
  const first = current[0];
  const previous = current.at(-1);
  if (first === undefined || previous === undefined) return false;
  if (unit.startMs - previous.endMs >= PAUSE_MS) return true;
  if (SENTENCE_END.test(previous.text)) return true;
  if (unit.endMs - first.startMs > MAX_CUE_MS) return true;
  if (current.length === 1 && width(previous.text) > MAX_LINE_GRAPHEMES) return true;
  if (width(unit.text) > MAX_LINE_GRAPHEMES) return true;
  return breakLines([...current, unit]) === undefined;
}

/**
 * Whether a translation segment boundary lies between the cue so far and the next unit. A joined
 * span counts as its first word, as in the pages (`breaksAfter`): a boundary inside it falls after it.
 */
function crossesSegment(boundaries: readonly number[], current: CaptionUnit[], unit: CaptionUnit) {
  const left = current.at(-1)?.words[0] ?? -1;
  return crossesBoundary(boundaries, left, Math.min(...unit.words));
}

function groupUnits(units: readonly CaptionUnit[], boundaries: readonly number[]): CaptionUnit[][] {
  const groups: CaptionUnit[][] = [];
  for (const unit of units) {
    const current = groups.at(-1);
    const fresh = current === undefined || crossesSegment(boundaries, current, unit);
    if (fresh || startsNewCue(current, unit)) groups.push([unit]);
    else current.push(unit);
  }
  return groups;
}

/** Start = first frame that shows the first unit; end = first frame at the next cue (or unit end). */
function draftsFrom(groups: readonly CaptionUnit[][], rate: FrameRate): Draft[] {
  return groups.map((units, index) => {
    const first = units[0];
    const last = units.at(-1);
    const nextStart = groups[index + 1]?.[0]?.startMs;
    const rawEnd = Math.min(last?.highlightEndMs ?? 0, nextStart ?? Infinity);
    return { units, startMs: shownAtMs(rate, first?.startMs ?? 0), endMs: shownAtMs(rate, rawEnd) };
  });
}

function joinDrafts(head: Draft, tail: Draft): Draft {
  return { units: [...head.units, ...tail.units], startMs: head.startMs, endMs: tail.endMs };
}

/**
 * A cue that would show for zero frames (end <= start) or start on the same frame as the cue
 * before it is merged into its neighbour: never a zero-length or out-of-order cue. A first cue that
 * snaps onto the next cue's frame is merged by the same check. Real units are >= 120 ms so this is a safety net.
 */
function mergeDegenerate(drafts: readonly Draft[]): Draft[] {
  const merged: Draft[] = [];
  for (const draft of drafts) {
    const previous = merged.at(-1);
    const bad = draft.endMs <= draft.startMs || (previous && draft.startMs <= previous.startMs);
    if (previous !== undefined && bad) merged[merged.length - 1] = joinDrafts(previous, draft);
    else merged.push(draft);
  }
  return merged;
}

/** Grow a short cue into the silence after it, never into the next cue, past the reel end or past 7 s. */
function withMinimumDuration(drafts: readonly Draft[], durationMs: number): Draft[] {
  return drafts.map((draft, index) => {
    const limit = Math.min(drafts[index + 1]?.startMs ?? durationMs, durationMs);
    const grown = Math.max(draft.endMs, draft.startMs + MIN_CUE_MS);
    return { ...draft, endMs: Math.min(grown, limit, draft.startMs + MAX_CUE_MS) };
  });
}

function toCue(draft: Draft): SubtitleCue {
  const lines = breakLines(draft.units) ?? [textOf(draft.units)];
  return { startMs: draft.startMs, endMs: draft.endMs, lines };
}

/**
 * Turns the timeline words into subtitle cues for SRT/VTT export. Same units, pauses and frame
 * snapping as the burned-in captions, but grouped by text only: at most 2 lines of 42
 * graphemes and 7 s per cue, a new cue at a pause or sentence end. Text is never upper-cased.
 * With translation `boundaries` (`segmentBoundaries`), a cue never spans two segments, so the
 * spoken file lines up with the translation file; without them the cues are as before.
 */
export function buildSubtitleCues(
  words: readonly TimelineWord[],
  rate: FrameRate,
  opts: { readonly durationMs: number; readonly boundaries?: readonly number[] },
): SubtitleCue[] {
  const boundaries = opts.boundaries ?? [];
  const groups = groupUnits(buildCaptionUnits(words, boundaries).map(tidy), boundaries);
  const merged = mergeDegenerate(draftsFrom(groups, rate));
  return withMinimumDuration(merged, opts.durationMs).map(toCue);
}
