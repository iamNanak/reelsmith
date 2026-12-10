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

/** Clause ends: a comma, semicolon, colon or dash, with an optional closing quote/bracket. */
const CLAUSE_END = /[,;:–—]["'”’)\]]*$/u;

const midMs = (unit: CaptionUnit) => (unit.startMs + unit.endMs) / 2;

/** Whether a hard cut or shot change falls between two units (each counts at its middle). */
function crossesBreak(breaksMs: readonly number[], left: CaptionUnit, right: CaptionUnit) {
  const from = midMs(left);
  const to = midMs(right);
  return breaksMs.some((at) => at > from && at <= to);
}

/** A comma after these is speech rhythm ("you know,", "and,"), not a clause end. */
const SOFT_COMMA_WORDS = new Set(
  'know like so and but or well um uh yeah right okay ok actually basically matlab toh'.split(' '),
);

function isClauseEnd(text: string): boolean {
  if (!CLAUSE_END.test(text)) return false;
  const last = text.split(/\s+/u).at(-1) ?? '';
  return !SOFT_COMMA_WORDS.has(last.replace(/[^\p{L}']+/gu, '').toLowerCase());
}

/** After a clause, a page at least half full ends there rather than at the next overflow. */
function endsClause(draft: Draft | undefined, previous: CaptionUnit, rule: LineRule): boolean {
  if (rule.kind === 'word' || draft === undefined || !isClauseEnd(previous.text)) return false;
  const filled = draft.reduce((sum, line) => sum + lineLength(line), 0);
  return filled * 2 >= rule.chars * maxLinesOf(rule);
}

function lineLength(line: readonly CaptionUnit[]): number {
  return graphemeCount(line.map((unit) => unit.text).join(' '));
}

function breaksAfter(context: PlaceContext, unit: CaptionUnit, draft: Draft | undefined): boolean {
  const { previous, boundaries } = context;
  if (previous === undefined) return false;
  // A joined span counts as its first word, as in the units: a boundary inside it falls after it.
  const lastWord = previous.words[0] ?? 0;
  return (
    unit.startMs - previous.endMs >= PAUSE_MS ||
    SENTENCE_END.test(previous.text) ||
    crossesBoundary(boundaries, lastWord, unit.words[0] ?? lastWord) ||
    crossesBreak(context.breaksMs, previous, unit) ||
    (context.clauses && endsClause(draft, previous, context.rule))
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
  const newPage = draft === undefined || rule.kind === 'word' || breaksAfter(context, unit, draft);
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
  readonly breaksMs: readonly number[];
  readonly clauses: boolean;
}

function translationOf(
  first: CaptionUnit | undefined,
  segments: readonly TranslationSegment[],
): CaptionPage['translation'] {
  const segment = segmentIndexOf(segments, first?.words[0] ?? -1);
  const text = segments[segment ?? -1]?.text;
  return segment === undefined || text === undefined ? undefined : { text, segment };
}

/** The page's end: its last unit's highlight end, but never past the next hard cut. */
function pageEndMs(last: CaptionUnit | undefined, breaksMs: readonly number[]): number {
  if (last === undefined) return 0;
  const next = breaksMs.find((at) => at > midMs(last));
  const end = last.highlightEndMs;
  return next === undefined || next >= end ? end : Math.max(next, last.endMs);
}

function toPage(lines: Draft, options: ResolvedPageOptions): CaptionPage {
  const { segments } = options;
  const first = lines[0]?.[0];
  const last = lines.at(-1)?.at(-1);
  const endMs = pageEndMs(last, options.breaksMs);
  const page = { lines, startMs: first?.startMs ?? 0, endMs };
  const translation = translationOf(first, segments);
  return translation === undefined ? page : { ...page, translation };
}

/** How pages are filled: the width check, the line rule and the translation segments. */
export interface PageOptions {
  readonly fits?: LineFits;
  readonly rule?: LineRule;
  /** The plan's translation segments, any order. Each boundary starts a new page. */
  readonly translation?: readonly TranslationSegment[];
  /**
   * Output ms of hard cuts and shot changes, ascending: a page never crosses one (each unit
   * belongs to the side its middle is on), and a page's end never runs past the next one.
   */
  readonly breaksMs?: readonly number[];
  /** A page at least half full ends at a clause mark (, ; : –) rather than mid-clause. */
  readonly clauses?: boolean;
}

interface ResolvedPageOptions {
  readonly segments: readonly TranslationSegment[];
  readonly breaksMs: readonly number[];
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
  const { fits = ANY_WIDTH, rule = DEFAULT_LINE_RULE, breaksMs = [], clauses = false } = options;
  const segments = sortSegments(options.translation ?? []);
  const boundaries = segmentBoundaries(segments);
  const drafts: Draft[] = [];
  units.forEach((unit, index) => {
    const previous = units[index - 1];
    placeUnit(drafts, unit, { previous, fits, rule, boundaries, breaksMs, clauses });
  });
  return drafts.map((draft) => toPage(draft, { segments, breaksMs }));
}

export function buildCaptionPages(
  units: readonly CaptionUnit[],
  fits: LineFits = ANY_WIDTH,
  rule: LineRule = DEFAULT_LINE_RULE,
): CaptionPage[] {
  return buildCaptionPagesWith(units, { fits, rule });
}
