import { resolveAnchor, type PlanIssue, type Timeline, type WordAnchor } from '@reelsmith/schema';

/**
 * Checks the word anchors inside a style's slots. The slot JSON Schema checks shape only; these
 * rules need the transcript and the cuts: the words exist, at least one is kept, anchors do not
 * overlap, and ids are unique.
 */
export interface AnchoredEntry {
  readonly id: string;
  readonly anchor: WordAnchor;
  /** Plan path of the entry, e.g. "style.slots.featured[1]". */
  readonly path: string;
}

export interface AnchorContext {
  readonly timeline: Timeline;
  /** Number of words in the analysis transcript. */
  readonly wordCount: number;
}

function issue(
  entry: AnchoredEntry,
  code: string,
  detail: { suffix: string; message: string },
): PlanIssue {
  return { severity: 'error', code, path: entry.path + detail.suffix, message: detail.message };
}

function shapeIssue(entry: AnchoredEntry, wordCount: number): PlanIssue | undefined {
  const { startWord, endWord } = entry.anchor;
  if (endWord < startWord) {
    const message = `Anchor of "${entry.id}" ends (word ${String(endWord)}) before it starts.`;
    return issue(entry, 'SLOT_ANCHOR_INVALID', { suffix: '.anchor', message });
  }
  if (endWord >= wordCount) {
    const message = `Word ${String(endWord)} does not exist; the transcript has ${String(wordCount)} words.`;
    return issue(entry, 'SLOT_ANCHOR_UNKNOWN_WORD', { suffix: '.anchor.endWord', message });
  }
  return undefined;
}

function keptCount(timeline: Timeline, anchor: WordAnchor): number {
  return timeline.words.filter((w) => w.i >= anchor.startWord && w.i <= anchor.endWord).length;
}

function cutIssue(entry: AnchoredEntry, timeline: Timeline): PlanIssue | undefined {
  if (resolveAnchor(timeline, entry.anchor) === undefined) {
    return {
      ...issue(entry, 'FEATURED_WORD_CUT', {
        suffix: '.anchor',
        message: `Every word of "${entry.id}" is inside a cut, so it would never be shown.`,
      }),
      hint: 'Anchor it to a kept word, or remove the cut.',
    };
  }
  const total = entry.anchor.endWord - entry.anchor.startWord + 1;
  if (keptCount(timeline, entry.anchor) === total) return undefined;
  return {
    severity: 'warning',
    code: 'FEATURED_SPANS_CUT',
    path: `${entry.path}.anchor`,
    message: `"${entry.id}" spans a cut; it plays over the kept words only.`,
  };
}

function overlapIssues(entries: readonly AnchoredEntry[]): PlanIssue[] {
  const sorted = [...entries].sort((a, b) => a.anchor.startWord - b.anchor.startWord);
  return sorted.flatMap((entry, index): PlanIssue[] => {
    const previous = sorted[index - 1];
    if (previous === undefined || entry.anchor.startWord > previous.anchor.endWord) return [];
    const message = `"${entry.id}" overlaps "${previous.id}"; anchors must not share words.`;
    return [issue(entry, 'SLOT_ANCHORS_OVERLAP', { suffix: '.anchor', message })];
  });
}

function duplicateIssues(entries: readonly AnchoredEntry[]): PlanIssue[] {
  const seen = new Set<string>();
  return entries.flatMap((entry): PlanIssue[] => {
    const repeated = seen.has(entry.id);
    seen.add(entry.id);
    const message = `Id "${entry.id}" is used twice; ids must be unique.`;
    return repeated ? [issue(entry, 'SLOT_ID_DUPLICATE', { suffix: '.id', message })] : [];
  });
}

export function checkSlotAnchors(
  entries: readonly AnchoredEntry[],
  context: AnchorContext,
): PlanIssue[] {
  const perEntry = entries.flatMap((entry): PlanIssue[] => {
    const shape = shapeIssue(entry, context.wordCount);
    if (shape !== undefined) return [shape];
    const cut = cutIssue(entry, context.timeline);
    return cut === undefined ? [] : [cut];
  });
  const valid = entries.filter((entry) => shapeIssue(entry, context.wordCount) === undefined);
  return [...perEntry, ...overlapIssues(valid), ...duplicateIssues(entries)];
}
