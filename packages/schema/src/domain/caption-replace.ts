/**
 * The caption dictionary (`captions.replace`): fixes a misheard or split phrase everywhere it is
 * spoken. Pure; buildTimeline applies it, the analysis checks report on it.
 */

/** One rule: the transcript words to find and the text to show instead. */
export interface ReplaceRule {
  readonly from: string;
  readonly to: string;
}

/** A kept transcript word, in output order, with its transcript text. */
export interface ReplaceWord {
  readonly i: number;
  readonly text: string;
}

export interface ReplaceInput {
  readonly words: readonly ReplaceWord[];
  readonly rules: readonly ReplaceRule[];
  /** Transcript indexes with a per-word caption override: a span holding one is not replaced. */
  readonly overridden: ReadonlySet<number>;
}

/** A rule found at `start` (a position in `words`) covering `length` words. */
export interface ReplaceMatch {
  readonly rule: number;
  readonly start: number;
  readonly length: number;
}

export interface ReplaceScan {
  /** The matches that replace text, left to right, never overlapping. */
  readonly applied: readonly ReplaceMatch[];
  /** Matches that would have won but hold a per-word override. */
  readonly skipped: readonly ReplaceMatch[];
  /** Matches of other rules that lost to an applied match on the same words. */
  readonly overlaps: readonly { readonly loser: ReplaceMatch; readonly winner: ReplaceMatch }[];
  /** Rules that match somewhere in the kept words. */
  readonly matched: ReadonlySet<number>;
}

/** The replaced text of one span; its first word shows `text`, the rest join it. */
export interface ReplacedSpan {
  readonly words: readonly number[];
  readonly text: string;
}

const EDGE_PUNCTUATION = /^\p{P}+|\p{P}+$/gu;
const TRAILING_PUNCTUATION = /\p{P}+$/u;

/** A word as rules compare it: NFC, lower case (locale independent), no edge punctuation. */
export function replaceWordKey(word: string): string {
  return word.normalize('NFC').toLowerCase().replace(EDGE_PUNCTUATION, '');
}

function ruleKeys(from: string): string[] {
  return from.trim().split(/\s+/u).map(replaceWordKey);
}

/** A rule's `from` as one comparable key: two rules with the same key are the same rule. */
export function replaceRuleKey(from: string): string {
  return ruleKeys(from).join(' ');
}

function matchesAt(words: readonly ReplaceWord[], keys: readonly string[], start: number): boolean {
  const first = words[start];
  if (first === undefined) return false;
  return keys.every((key, k) => {
    const word = words[start + k];
    return word !== undefined && word.i === first.i + k && replaceWordKey(word.text) === key;
  });
}

/** Every place every rule matches, ranked per position: longest first, then list order. */
function rawMatches(input: ReplaceInput): ReplaceMatch[] {
  const keys = input.rules.map((rule) => ruleKeys(rule.from));
  const found: ReplaceMatch[] = [];
  input.words.forEach((_, start) => {
    keys.forEach((ruleKey, rule) => {
      if (matchesAt(input.words, ruleKey, start)) {
        found.push({ rule, start, length: ruleKey.length });
      }
    });
  });
  return found.sort((a, b) => a.start - b.start || b.length - a.length || a.rule - b.rule);
}

function holdsOverride(input: ReplaceInput, match: ReplaceMatch): boolean {
  const span = input.words.slice(match.start, match.start + match.length);
  return span.some((word) => input.overridden.has(word.i));
}

function overlapsMatch(a: ReplaceMatch, b: ReplaceMatch): boolean {
  return a.start < b.start + b.length && b.start < a.start + a.length;
}

function choose(input: ReplaceInput, raw: readonly ReplaceMatch[]) {
  const applied: ReplaceMatch[] = [];
  const skipped: ReplaceMatch[] = [];
  let position = 0;
  while (position < input.words.length) {
    const here = raw.filter((match) => match.start === position);
    const winner = here.find((match) => !holdsOverride(input, match));
    const blocked = winner === undefined ? here : here.slice(0, here.indexOf(winner));
    skipped.push(...blocked);
    if (winner !== undefined) applied.push(winner);
    position += winner?.length ?? 1;
  }
  return { applied, skipped };
}

/** Finds which rules apply where (left to right, longest wins, no overlaps) and why others not. */
export function scanReplacements(input: ReplaceInput): ReplaceScan {
  const raw = rawMatches(input);
  const { applied, skipped } = choose(input, raw);
  const overlaps = raw.flatMap((loser) => {
    if (applied.includes(loser) || skipped.includes(loser)) return [];
    const winner = applied.find((m) => m.rule !== loser.rule && overlapsMatch(m, loser));
    return winner === undefined ? [] : [{ loser, winner }];
  });
  return { applied, skipped, overlaps, matched: new Set(raw.map((match) => match.rule)) };
}

function spanText(to: string, last: ReplaceWord | undefined): string {
  if (TRAILING_PUNCTUATION.test(to)) return to;
  const trailing = last?.text.match(TRAILING_PUNCTUATION)?.[0] ?? '';
  return `${to}${trailing}`;
}

/** The spans the dictionary replaces in the kept words, left to right. */
export function applyReplacements(input: ReplaceInput): ReplacedSpan[] {
  return scanReplacements(input).applied.map((match) => {
    const span = input.words.slice(match.start, match.start + match.length);
    const to = input.rules[match.rule]?.to ?? '';
    return { words: span.map((word) => word.i), text: spanText(to, span.at(-1)) };
  });
}
