import { DEFAULT_LINE_RULE, maxLinesOf, type LineRule } from './caption-axes.js';
import {
  crossesBoundary,
  segmentBoundaries,
  segmentIndexOf,
  sortSegments,
  type TranslationSegment,
} from './caption-segments.js';
import { PAUSE_MS, type CaptionUnit } from './caption-units.js';
import { graphemeCount } from './scripts.js';

/**
 * A caption page is what is on screen at once: by the line rule, one word, or at most 1 or 2 lines
 * of at most `chars` graphemes (2 lines of 18 by default). A new page starts when a line would
 * overflow the last line, after a pause, or after a sentence.
 * With a `fits` check (the real fonts, at the smallest caption size) a line also never grows
 * wider than the safe box, so layout never has to break it again.
 */
export interface CaptionPage {
  readonly lines: readonly (readonly CaptionUnit[])[];
  readonly startMs: number;
  readonly endMs: number;
  /**
   * The translated second line of the segment this page lies in. Only on pages inside a segment,
   * and only when the plan draws a translation; a segment over several pages repeats it.
   */
  readonly translation?: { readonly text: string; readonly segment: number };
}

/** Sentence ends: . ? ! (with optional closing quote/bracket) and the Devanagari danda । ॥. */
export const SENTENCE_END = /[.?!।॥]["'”’)\]]*$/u;

function lineLength(line: readonly CaptionUnit[]): number {
  return graphemeCount(line.map((unit) => unit.text).join(' '));
}

function breaksAfter(context: PlaceContext, unit: CaptionUnit): boolean {
  const { previous, boundaries } = context;
  if (previous === undefined) return false;
  // A joined span counts as its first word, as in the units: a boundary inside it falls after it.
  const lastWord = previous.words[0] ?? 0;
  return (
    unit.startMs - previous.endMs >= PAUSE_MS ||
    SENTENCE_END.test(previous.text) ||
    crossesBoundary(boundaries, lastWord, unit.words[0] ?? lastWord)
  );
}

/** Whether a line of more than one unit is narrow enough to show. */
export type LineFits = (line: readonly CaptionUnit[]) => boolean;

const ANY_WIDTH: LineFits = () => true;

/** Lines of one page being filled. */
type Draft = CaptionUnit[][];

/** Graphemes a line may hold; a word page has one unit and never grows a line. */
function charsOf(rule: LineRule): number {
  return rule.kind === 'word' ? 0 : rule.chars;
}

function fitsLastLine(draft: Draft, unit: CaptionUnit, context: PlaceContext): boolean {
  const line = draft.at(-1);
  if (line === undefined) return false;
  const longer = [...line, unit];
  return lineLength(longer) <= charsOf(context.rule) && context.fits(longer);
}

function placeUnit(drafts: Draft[], unit: CaptionUnit, context: PlaceContext): void {
  const { rule } = context;
  const draft = drafts.at(-1);
  const newPage = draft === undefined || rule.kind === 'word' || breaksAfter(context, unit);
  if (newPage) {
    drafts.push([[unit]]);
  } else if (fitsLastLine(draft, unit, context)) {
    draft.at(-1)?.push(unit);
  } else if (draft.length < maxLinesOf(rule)) {
    draft.push([unit]);
  } else {
    drafts.push([[unit]]);
  }
}

interface PlaceContext {
  readonly previous: CaptionUnit | undefined;
  readonly fits: LineFits;
  readonly rule: LineRule;
  readonly boundaries: readonly number[];
}

function translationOf(
  first: CaptionUnit | undefined,
  segments: readonly TranslationSegment[],
): CaptionPage['translation'] {
  const segment = segmentIndexOf(segments, first?.words[0] ?? -1);
  const text = segments[segment ?? -1]?.text;
  return segment === undefined || text === undefined ? undefined : { text, segment };
}

function toPage(lines: Draft, segments: readonly TranslationSegment[]): CaptionPage {
  const first = lines[0]?.[0];
  const last = lines.at(-1)?.at(-1);
  const page = { lines, startMs: first?.startMs ?? 0, endMs: last?.highlightEndMs ?? 0 };
  const translation = translationOf(first, segments);
  return translation === undefined ? page : { ...page, translation };
}

/** How pages are filled: the width check, the line rule and the translation segments. */
export interface PageOptions {
  readonly fits?: LineFits;
  readonly rule?: LineRule;
  /** The plan's translation segments, any order. Each boundary starts a new page. */
  readonly translation?: readonly TranslationSegment[];
}

/**
 * Builds the pages. Each translation segment boundary starts a new page, and each page inside a
 * segment carries its text; `segment` indexes the segments in word order. Without segments the
 * pages are exactly those of `buildCaptionPages(units, fits, rule)`.
 */
export function buildCaptionPagesWith(
  units: readonly CaptionUnit[],
  options: PageOptions,
): CaptionPage[] {
  const { fits = ANY_WIDTH, rule = DEFAULT_LINE_RULE } = options;
  const segments = sortSegments(options.translation ?? []);
  const boundaries = segmentBoundaries(segments);
  const drafts: Draft[] = [];
  units.forEach((unit, index) => {
    placeUnit(drafts, unit, { previous: units[index - 1], fits, rule, boundaries });
  });
  return drafts.map((draft) => toPage(draft, segments));
}

export function buildCaptionPages(
  units: readonly CaptionUnit[],
  fits: LineFits = ANY_WIDTH,
  rule: LineRule = DEFAULT_LINE_RULE,
): CaptionPage[] {
  return buildCaptionPagesWith(units, { fits, rule });
}
