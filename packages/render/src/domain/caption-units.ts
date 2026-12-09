import type { TimelineWord } from '@reelsmith/schema';
import { crossesBoundary } from './caption-segments.js';

/**
 * A caption unit is what lights up as one step of the word-by-word highlight. Usually one word;
 * a word shorter than 120 ms joins a neighbour so the highlight never flashes for 2–3 frames.
 * All times are OUTPUT ms (after cuts).
 */
export interface CaptionUnit {
  /** Transcript word indexes (`Analysis.transcript.words[i]`). */
  readonly words: readonly number[];
  readonly text: string;
  readonly emphasis: boolean;
  readonly startMs: number;
  readonly endMs: number;
  /** The highlight stays until the next unit starts, unless a pause comes first. */
  readonly highlightEndMs: number;
}

const MIN_UNIT_MS = 120;
/** A silence this long is a pause: the highlight ends and (in pages) a new page starts. */
export const PAUSE_MS = 400;

type Group = TimelineWord[];

function span(group: Group): { startMs: number; endMs: number } {
  const first = group[0];
  const last = group.at(-1);
  return { startMs: first?.output.startMs ?? 0, endMs: last?.output.endMs ?? 0 };
}

function isShort(range: { startMs: number; endMs: number }): boolean {
  return range.endMs - range.startMs < MIN_UNIT_MS;
}

function closeTo(earlierEndMs: number, laterStartMs: number): boolean {
  return laterStartMs - earlierEndMs < PAUSE_MS;
}

/** Whether two kept words lie in different translation segments. */
type Across = (left: TimelineWord, right: TimelineWord) => boolean;

function joinsCurrent(current: Group | undefined, word: TimelineWord, context: JoinContext) {
  const last = current?.at(-1);
  if (current === undefined || last === undefined || context.across(last, word)) return false;
  const range = span(current);
  if (!closeTo(range.endMs, word.output.startMs)) return false;
  if (isShort(range)) return true;
  const { next, across } = context;
  const noCloseNext =
    next === undefined || across(word, next) || !closeTo(word.output.endMs, next.output.startMs);
  return isShort(word.output) && noCloseNext;
}

interface JoinContext {
  readonly next: TimelineWord | undefined;
  readonly across: Across;
}

function groupWords(words: readonly TimelineWord[], boundaries: readonly number[]): Group[] {
  const across: Across = (left, right) => crossesBoundary(boundaries, left.i, right.i);
  const groups: Group[] = [];
  words.forEach((word, index) => {
    const current = groups.at(-1);
    if (joinsCurrent(current, word, { next: words[index + 1], across })) current?.push(word);
    else groups.push([word]);
  });
  return groups;
}

/** Word indexes joined to a span's first word by a `captions.replace` rule. */
type Joined = ReadonlyMap<number, readonly number[]>;

/**
 * A word joined to the span before it (`joinedTo`) adds no text: it only stretches that span's
 * timing, so "3D-printed" stays one word. A joined word whose span start is missing shows alone.
 */
function foldJoined(words: readonly TimelineWord[]): { words: TimelineWord[]; joined: Joined } {
  const folded: TimelineWord[] = [];
  const joined = new Map<number, number[]>();
  for (const word of words) {
    const head = folded.at(-1);
    if (word.joinedTo === undefined || head?.i !== word.joinedTo) {
      folded.push(word);
      continue;
    }
    const output = { startMs: head.output.startMs, endMs: word.output.endMs };
    folded[folded.length - 1] = { ...head, output };
    joined.set(head.i, [...(joined.get(head.i) ?? []), word.i]);
  }
  return { words: folded, joined };
}

function toUnit(group: Group, nextStartMs: number | undefined, joined: Joined): CaptionUnit {
  const { startMs, endMs } = span(group);
  const continues = nextStartMs !== undefined && closeTo(endMs, nextStartMs);
  return {
    words: group.flatMap((word) => [word.i, ...(joined.get(word.i) ?? [])]),
    text: group.map((word) => word.text).join(' '),
    emphasis: group.some((word) => word.emphasis),
    startMs,
    endMs,
    highlightEndMs: continues ? nextStartMs : endMs,
  };
}

/**
 * Turns the kept timeline words into highlight units, in order. A short word never joins across a
 * translation boundary (`segmentBoundaries`); a boundary inside a joined `captions.replace` span
 * therefore falls at the end of the span, because the span is one folded word.
 */
export function buildCaptionUnits(
  words: readonly TimelineWord[],
  boundaries: readonly number[] = [],
): CaptionUnit[] {
  const folded = foldJoined(words);
  const groups = groupWords(folded.words, boundaries);
  return groups.map((group, index) => {
    const next = groups[index + 1];
    return toUnit(group, next === undefined ? undefined : span(next).startMs, folded.joined);
  });
}
