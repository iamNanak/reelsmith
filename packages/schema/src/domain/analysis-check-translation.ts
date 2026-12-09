import type { TranscriptWord } from './analysis.js';
import type { CaptionTranslationSegment } from './caption-translation.js';
import type { Captions } from './caption.js';
import type { PlanIssue } from './issues.js';
import type { TimelineWord } from './timeline.js';

export interface CaptionTranslationInput {
  readonly captions: Captions;
  readonly words: readonly TranscriptWord[];
  /** The words that survive the cuts, in order (buildTimeline's words). */
  readonly kept: readonly TimelineWord[];
}

interface Located {
  readonly segment: CaptionTranslationSegment;
  /** Position in the plan's list, used in paths and messages. */
  readonly at: number;
}

const MAX_LISTED_GAPS = 10;
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;

function pathOf(at: number): string {
  return `captions.translation.segments[${String(at)}]`;
}

function inRange(input: CaptionTranslationInput, { segment, at }: Located): PlanIssue[] {
  const count = input.words.length;
  const bad = [segment.startWord, segment.endWord].find((index) => index >= count);
  if (bad === undefined) return [];
  return [
    {
      severity: 'error',
      code: 'WORD_OUT_OF_RANGE',
      path: pathOf(at),
      message: `Word ${String(bad)} does not exist; the transcript has ${String(count)} words.`,
      hint:
        count === 0 ? 'Remove this segment.' : `Use word indexes from 0 to ${String(count - 1)}.`,
    },
  ];
}

/** Segments sorted by start word; plan order does not matter. */
function sorted(input: CaptionTranslationInput): Located[] {
  const segments = input.captions.translation?.segments ?? [];
  return segments
    .map((segment, at) => ({ segment, at }))
    .sort((a, b) => a.segment.startWord - b.segment.startWord || a.at - b.at);
}

function overlaps(items: readonly Located[]): PlanIssue[] {
  const issues: PlanIssue[] = [];
  let reach: Located | undefined;
  for (const item of items) {
    if (reach !== undefined && item.segment.startWord <= reach.segment.endWord) {
      issues.push({
        severity: 'error',
        code: 'CAPTION_TRANSLATION_OVERLAP',
        path: pathOf(item.at),
        message: `${pathOf(reach.at)} (words ${rangeText(reach.segment)}) and ${pathOf(item.at)} (words ${rangeText(item.segment)}) share a word, so one word would have two translations.`,
        hint: 'Make the ranges not touch: each transcript word belongs to at most one segment.',
      });
    }
    if (reach === undefined || item.segment.endWord > reach.segment.endWord) reach = item;
  }
  return issues;
}

function rangeText(range: { readonly startWord: number; readonly endWord: number }): string {
  return range.startWord === range.endWord
    ? String(range.startWord)
    : `${String(range.startWord)}–${String(range.endWord)}`;
}

function cutIssues(input: CaptionTranslationInput, { segment, at }: Located): PlanIssue[] {
  const keptIndexes = new Set(input.kept.map((word) => word.i));
  const last = Math.min(segment.endWord, input.words.length - 1);
  const total = last - segment.startWord + 1;
  let cut = 0;
  for (let i = segment.startWord; i <= last; i += 1) {
    if (!keptIndexes.has(i)) cut += 1;
  }
  if (cut === 0 || total <= 0) return [];
  const all = cut === total;
  return [
    {
      severity: 'warning',
      code: all ? 'CAPTION_TRANSLATION_CUT' : 'CAPTION_TRANSLATION_PARTLY_CUT',
      path: pathOf(at),
      message: all
        ? `Every word of this segment (words ${rangeText(segment)}) is cut, so its translation never shows.`
        : `${String(cut)} of the ${String(total)} words of this segment (words ${rangeText(segment)}) are cut, so the translation may still mention words that are cut.`,
      hint: all
        ? 'Remove this segment, or shorten the cut.'
        : 'Rewrite the translation for the words that remain, or shorten the cut.',
    },
  ];
}

function gaps(input: CaptionTranslationInput, items: readonly Located[]): PlanIssue[] {
  const covered = (word: number) =>
    items.some(({ segment }) => word >= segment.startWord && word <= segment.endWord);
  const ranges: { startWord: number; endWord: number }[] = [];
  let open: { startWord: number; endWord: number } | undefined;
  for (const { i } of input.kept) {
    if (covered(i)) {
      open = undefined;
    } else if (open === undefined) {
      open = { startWord: i, endWord: i };
      ranges.push(open);
    } else {
      open.endWord = i;
    }
  }
  if (ranges.length === 0) return [];
  const listed = ranges.slice(0, MAX_LISTED_GAPS).map(rangeText).join(', ');
  const more =
    ranges.length > MAX_LISTED_GAPS ? ` and ${String(ranges.length - MAX_LISTED_GAPS)} more` : '';
  return [
    {
      severity: 'warning',
      code: 'CAPTION_TRANSLATION_GAPS',
      path: 'captions.translation',
      message: `Kept words not covered by any translation segment: ${listed}${more}. Captions on those words show no second line.`,
      hint: 'Add segments for these words, or leave them if the gap is intended.',
    },
  ];
}

/** Boundaries between kept words that land inside a joined `captions.replace` span. */
function splitIssues(input: CaptionTranslationInput, items: readonly Located[]): PlanIssue[] {
  const joined = new Map(input.kept.map((word) => [word.i, word.joinedTo]));
  const seen = new Set<number>();
  const issues: PlanIssue[] = [];
  for (const { segment, at } of items) {
    const nextIndex = input.kept.findIndex((word) => word.i > segment.endWord);
    const after = input.kept[nextIndex]?.i;
    for (const right of [segment.startWord, after]) {
      if (right === undefined || seen.has(right) || joined.get(right) === undefined) continue;
      seen.add(right);
      issues.push({
        severity: 'warning',
        code: 'CAPTION_TRANSLATION_SPLITS_SPAN',
        path: pathOf(at),
        message: `A segment boundary falls inside a captions.replace span (word ${String(right)} is joined to word ${String(joined.get(right))}); the boundary moves to the end of the span.`,
        hint: 'Start and end segments at whole replace spans so the translation matches the words shown.',
      });
    }
  }
  return issues;
}

function rtlIssues({ segment, at }: Located): PlanIssue[] {
  if (!RTL.test(segment.text)) return [];
  return [
    {
      severity: 'error',
      code: 'CAPTION_TRANSLATION_RTL_UNSUPPORTED',
      path: `${pathOf(at)}.text`,
      message:
        'Arabic and Hebrew translations are not supported yet: they would be drawn as empty boxes.',
      hint: 'Translate into a left-to-right language, or remove the translation.',
    },
  ];
}

/** Checks for `captions.translation`; they run whether or not the translation is burned in. */
export function checkCaptionTranslation(input: CaptionTranslationInput): PlanIssue[] {
  const items = sorted(input);
  if (items.length === 0) return [];
  const range = items.flatMap((item) => inRange(input, item));
  const valid = items.filter(({ segment }) => segment.endWord < input.words.length);
  return [
    ...range,
    ...overlaps(items),
    ...valid.flatMap((item) => cutIssues(input, item)),
    ...gaps(input, items),
    ...splitIssues(input, valid),
    ...items.flatMap(rtlIssues),
  ];
}
