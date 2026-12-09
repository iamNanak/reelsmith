import { DEFAULT_LINE_RULE, maxLinesOf, type LineRule } from './caption-axes.js';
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
}

/** Sentence ends: . ? ! (with optional closing quote/bracket) and the Devanagari danda । ॥. */
export const SENTENCE_END = /[.?!।॥]["'”’)\]]*$/u;

function lineLength(line: readonly CaptionUnit[]): number {
  return graphemeCount(line.map((unit) => unit.text).join(' '));
}

function breaksAfter(previous: CaptionUnit, next: CaptionUnit): boolean {
  return next.startMs - previous.endMs >= PAUSE_MS || SENTENCE_END.test(previous.text);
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
  const { previous, rule } = context;
  const draft = drafts.at(-1);
  const newPage =
    draft === undefined ||
    rule.kind === 'word' ||
    (previous !== undefined && breaksAfter(previous, unit));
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
}

function toPage(lines: Draft): CaptionPage {
  const first = lines[0]?.[0];
  const last = lines.at(-1)?.at(-1);
  return { lines, startMs: first?.startMs ?? 0, endMs: last?.highlightEndMs ?? 0 };
}

export function buildCaptionPages(
  units: readonly CaptionUnit[],
  fits: LineFits = ANY_WIDTH,
  rule: LineRule = DEFAULT_LINE_RULE,
): CaptionPage[] {
  const drafts: Draft[] = [];
  units.forEach((unit, index) => {
    placeUnit(drafts, unit, { previous: units[index - 1], fits, rule });
  });
  return drafts.map(toPage);
}
