import type { FractionBox } from '@reelsmith/viz';
import type { SeenTextLine } from '../ports/broll-library.port.js';

interface Word {
  readonly key: string;
  readonly line: number;
  readonly pos: number;
  readonly start: number;
  readonly endLine: number;
  readonly end: number;
}

interface Found {
  readonly first: Word | undefined;
  readonly last: Word | undefined;
  readonly matched: number;
}

interface Hit {
  readonly first: Word;
  readonly last: Word;
  readonly span: number;
}

const MIN_WORDS = 3;
const MIN_SHARE = 0.8;

function wordKey(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]/gu, '');
}

function sortLines(lines: readonly SeenTextLine[]): SeenTextLine[] {
  return [...lines].sort((a, b) =>
    Math.abs(a.y - b.y) < Math.min(a.height, b.height) / 2 ? a.x - b.x : a.y - b.y,
  );
}

function splitWords(text: string): { text: string; start: number; end: number }[] {
  return [...text.matchAll(/\S+/g)].map((m) => ({
    text: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }));
}

/** Words of every line, with a word split by a line-end hyphen joined to the next line's first. */
function flatten(lines: readonly SeenTextLine[]): Word[] {
  const out: Word[] = [];
  let joined: { key: string; line: number; pos: number; start: number } | undefined;
  lines.forEach((l, line) => {
    const words = splitWords(l.text);
    words.forEach((w, n) => {
      if (joined && n === 0) {
        out.push({ ...joined, key: joined.key + wordKey(w.text), endLine: line, end: w.end });
        joined = undefined;
        return;
      }
      const hyphen = n === words.length - 1 && w.text.endsWith('-') && wordKey(w.text) !== '';
      if (hyphen && line < lines.length - 1) {
        joined = { key: wordKey(w.text), line, pos: n, start: w.start };
        return;
      }
      out.push({ key: wordKey(w.text), line, pos: n, start: w.start, endLine: line, end: w.end });
    });
  });
  return out;
}

const MAX_SKIP = 2;
const MAX_LINE_GAP = 2;
/** A wrapped quote continues among the first words of the next line. */
const LINE_LEAD = 2;

/** Quote index after matching `key`, allowing up to MAX_SKIP misread quote words; -1 if none. */
function advance(quote: readonly string[], qi: number, key: string): number {
  for (let skip = 0; skip <= MAX_SKIP; skip++) {
    if (key !== '' && quote[qi + skip] === key) return qi + skip + 1;
  }
  return -1;
}

function tooFar(w: Word, last: Word | undefined, startLine: number): boolean {
  return w.line > (last?.endLine ?? startLine) + MAX_LINE_GAP;
}

/** In-order scan from the first word on `startLine`; stops at a gap of more than 2 lines. */
function scan(
  words: readonly Word[],
  quote: readonly string[],
  startLine: number,
): Hit | undefined {
  let qi = 0;
  let matched = 0;
  let first: Word | undefined;
  let last: Word | undefined;
  for (const w of words) {
    if (w.line < startLine) continue;
    if (qi >= quote.length || tooFar(w, last, startLine)) break;
    if (last && w.line > last.endLine && w.pos >= LINE_LEAD) continue;
    const next = advance(quote, qi, w.key);
    if (next < 0) continue;
    first ??= w;
    last = w;
    matched++;
    qi = next;
  }
  const need = Math.ceil(quote.length * MIN_SHARE);
  return finish(need, { first, last, matched }, startLine);
}

function finish(need: number, found: Found, startLine: number): Hit | undefined {
  const { first, last, matched } = found;
  if (!first || !last || first.line !== startLine || matched < need) return undefined;
  return { first, last, span: last.endLine - first.line };
}

function boxesFor(lines: readonly SeenTextLine[], hit: Hit): FractionBox[] {
  const boxes: FractionBox[] = [];
  for (let i = hit.first.line; i <= hit.last.endLine; i++) {
    const l = lines[i];
    if (!l) continue;
    const len = Math.max(l.text.length, 1);
    const from = i === hit.first.line ? hit.first.start / len : 0;
    const to = i === hit.last.endLine ? hit.last.end / len : 1;
    boxes.push({ x: l.x + l.width * from, y: l.y, width: l.width * (to - from), height: l.height });
  }
  return boxes;
}

function quoteKeys(quote: string): string[] {
  return quote
    .split(/\s+/)
    .map(wordKey)
    .filter((k) => k !== '');
}

/** True when `quote` has fewer usable words than `quoteBoxes` needs to look for it. */
export function tooShortToFind(quote: string): boolean {
  return quoteKeys(quote).length < MIN_WORDS;
}

/**
 * Where a quoted sentence sits in the text lines seen in a screenshot: one box per line, the
 * first and last trimmed to where the quote starts and ends. `undefined` when under 80 % of
 * the quote's words are found, or the quote has fewer than 3 usable words.
 */
export function quoteBoxes(
  quote: string,
  seen: readonly SeenTextLine[],
): FractionBox[] | undefined {
  const keys = quoteKeys(quote);
  if (keys.length < MIN_WORDS) return undefined;
  const lines = sortLines(seen);
  const words = flatten(lines);
  let best: Hit | undefined;
  for (let s = 0; s < lines.length; s++) {
    const hit = scan(words, keys, s);
    if (hit && (!best || hit.span < best.span)) best = hit;
  }
  return best ? boxesFor(lines, best) : undefined;
}
