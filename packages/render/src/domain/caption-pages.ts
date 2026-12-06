import { PAUSE_MS, type CaptionUnit } from './caption-units.js';
import { graphemeCount } from './scripts.js';

/**
 * A caption page is what is on screen at once: at most 2 lines of at most 18 graphemes. A new
 * page starts when a line would overflow the second line, after a pause, or after a sentence.
 */
export interface CaptionPage {
  readonly lines: readonly (readonly CaptionUnit[])[];
  readonly startMs: number;
  readonly endMs: number;
}

export const MAX_LINE_GRAPHEMES = 18;
export const MAX_LINES = 2;

/** Sentence ends: . ? ! (with optional closing quote/bracket) and the Devanagari danda । ॥. */
const SENTENCE_END = /[.?!।॥]["'”’)\]]*$/u;

function lineLength(line: readonly CaptionUnit[]): number {
  return graphemeCount(line.map((unit) => unit.text).join(' '));
}

function breaksAfter(previous: CaptionUnit, next: CaptionUnit): boolean {
  return next.startMs - previous.endMs >= PAUSE_MS || SENTENCE_END.test(previous.text);
}

/** Lines of one page being filled. */
type Draft = CaptionUnit[][];

function fitsLastLine(draft: Draft, unit: CaptionUnit): boolean {
  const line = draft.at(-1);
  return line !== undefined && lineLength([...line, unit]) <= MAX_LINE_GRAPHEMES;
}

function placeUnit(drafts: Draft[], unit: CaptionUnit, previous?: CaptionUnit): void {
  const draft = drafts.at(-1);
  if (draft === undefined || (previous !== undefined && breaksAfter(previous, unit))) {
    drafts.push([[unit]]);
  } else if (fitsLastLine(draft, unit)) {
    draft.at(-1)?.push(unit);
  } else if (draft.length < MAX_LINES) {
    draft.push([unit]);
  } else {
    drafts.push([[unit]]);
  }
}

function toPage(lines: Draft): CaptionPage {
  const first = lines[0]?.[0];
  const last = lines.at(-1)?.at(-1);
  return { lines, startMs: first?.startMs ?? 0, endMs: last?.highlightEndMs ?? 0 };
}

export function buildCaptionPages(units: readonly CaptionUnit[]): CaptionPage[] {
  const drafts: Draft[] = [];
  units.forEach((unit, index) => {
    placeUnit(drafts, unit, units[index - 1]);
  });
  return drafts.map(toPage);
}
