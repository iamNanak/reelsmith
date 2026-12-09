import type { PlanIssue } from '@reelsmith/schema';
import type { CaptionDesign } from './caption-paint.js';
import type { TranslationSegment } from './caption-segments.js';
import { minTranslationPx, safeBox, type Size } from './geometry.js';
import { graphemeCount } from './scripts.js';

/**
 * Plan-time facts about a preset's second (translated) line, for agents and plan_edit: its size,
 * about how many characters fit one line, and how many lines it holds. The character count is an
 * estimate (a bold sans Latin character is about 0.6 em wide); render measures the real font,
 * shrinks to the floor and reports its own CAPTION_TRANSLATION_TOO_LONG. Pure.
 */
export interface TranslationSummary {
  /** Design pixels on the style's design canvas, never under the 60 px floor (at 1920 high). */
  readonly sizePx: number;
  readonly charsPerLine: number;
  readonly maxLines: number;
}

const CHAR_EM = 0.6;

/** The summary of a design's second line; undefined when the design has none. */
export function translationSummary(
  design: CaptionDesign,
  designSize: Size,
): TranslationSummary | undefined {
  const { translation, treatment } = design;
  if (translation === undefined) return undefined;
  const sizePx = Math.max(minTranslationPx(designSize.height), translation.sizePx);
  const inset = treatment.kind === 'box' ? treatment.padX : 0;
  const width = safeBox(designSize).width - 2 * inset;
  const charsPerLine = Math.max(1, Math.floor(width / (sizePx * CHAR_EM)));
  return { sizePx, charsPerLine, maxLines: translation.maxLines };
}

function rangeText(segment: TranslationSegment): string {
  return `${String(segment.startWord)}–${String(segment.endWord)}`;
}

function tooLong(segment: TranslationSegment, at: number, summary: TranslationSummary): PlanIssue {
  const count = graphemeCount(segment.text);
  return {
    severity: 'warning',
    code: 'CAPTION_TRANSLATION_TOO_LONG',
    path: `captions.translation.segments[${String(at)}]`,
    message: `The translation of words ${rangeText(segment)} has ${String(count)} characters; this preset’s second line holds about ${String(summary.charsPerLine)} per line, up to ${String(summary.maxLines)} lines, so it may need an extra line, which pushes the main line up on that page.`,
    hint: 'Shorten that translation, or split the segment into shorter phrases.',
  };
}

/** A warning for each segment longer than the preset's lines × characters per line. */
export function translationLengthHints(
  segments: readonly TranslationSegment[],
  summary: TranslationSummary,
): PlanIssue[] {
  const limit = summary.charsPerLine * summary.maxLines;
  return segments.flatMap((segment, at) =>
    graphemeCount(segment.text) > limit ? [tooLong(segment, at, summary)] : [],
  );
}
