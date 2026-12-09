import type { Captions, CaptionTranslationSegment } from '@reelsmith/schema';

/** A translated phrase keyed by the transcript words it covers (inclusive). */
export type TranslationSegment = CaptionTranslationSegment;

/** The segments in word order; the plan may list them in any order. */
export function sortSegments(
  segments: readonly TranslationSegment[],
): readonly TranslationSegment[] {
  return [...segments].sort((a, b) => a.startWord - b.startWord);
}

/**
 * Word indexes where a segment starts or where the words after one begin. A boundary `x` sits
 * between the words before `x` and the words from `x` on.
 */
export function segmentBoundaries(segments: readonly TranslationSegment[]): readonly number[] {
  const all = segments.flatMap((segment) => [segment.startWord, segment.endWord + 1]);
  return [...new Set(all)].sort((a, b) => a - b);
}

/** Whether a boundary lies after word `left` and at or before word `right` (`left < right`). */
export function crossesBoundary(
  boundaries: readonly number[],
  left: number,
  right: number,
): boolean {
  return boundaries.some((boundary) => boundary > left && boundary <= right);
}

/** The position of the segment that covers `word`, or undefined for a gap. */
export function segmentIndexOf(
  segments: readonly TranslationSegment[],
  word: number,
): number | undefined {
  const index = segments.findIndex(
    ({ startWord, endWord }) => word >= startWord && word <= endWord,
  );
  return index < 0 ? undefined : index;
}

/**
 * Whether a plan's captions draw a translation (R2): captions on, a translation, and `show` not
 * false. `show: false` keeps it for the subtitle file only.
 */
export function drawsTranslation(captions: Pick<Captions, 'enabled' | 'translation'>): boolean {
  const { enabled, translation } = captions;
  return enabled && translation !== undefined && translation.show !== false;
}
