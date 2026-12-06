import type { TimelineWord } from '@reelsmith/schema';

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

export const MIN_UNIT_MS = 120;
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

function joinsCurrent(current: Group | undefined, word: TimelineWord, next?: TimelineWord) {
  if (current === undefined) return false;
  const range = span(current);
  if (!closeTo(range.endMs, word.output.startMs)) return false;
  if (isShort(range)) return true;
  const noCloseNext = next === undefined || !closeTo(word.output.endMs, next.output.startMs);
  return isShort(word.output) && noCloseNext;
}

function groupWords(words: readonly TimelineWord[]): Group[] {
  const groups: Group[] = [];
  words.forEach((word, index) => {
    const current = groups.at(-1);
    if (joinsCurrent(current, word, words[index + 1])) current?.push(word);
    else groups.push([word]);
  });
  return groups;
}

function toUnit(group: Group, nextStartMs: number | undefined): CaptionUnit {
  const { startMs, endMs } = span(group);
  const continues = nextStartMs !== undefined && closeTo(endMs, nextStartMs);
  return {
    words: group.map((word) => word.i),
    text: group.map((word) => word.text).join(' '),
    emphasis: group.some((word) => word.emphasis),
    startMs,
    endMs,
    highlightEndMs: continues ? nextStartMs : endMs,
  };
}

/** Turns the kept timeline words into highlight units, in order. */
export function buildCaptionUnits(words: readonly TimelineWord[]): CaptionUnit[] {
  const groups = groupWords(words);
  return groups.map((group, index) => {
    const next = groups[index + 1];
    return toUnit(group, next === undefined ? undefined : span(next).startMs);
  });
}
