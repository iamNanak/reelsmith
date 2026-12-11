import { replaceRuleKey, replaceWordKey } from '@reelsmith/schema';

/** A name the user wants spelled one way (a product, brand or person), and how it is misheard. */
export interface BrandTerm {
  readonly term: string;
  /** What whisper writes instead ("real smith"), matched as whole words. */
  readonly soundsLike?: readonly string[];
}

export interface BrandWord {
  readonly i: number;
  readonly text: string;
  readonly confidence: number;
}

/** A caption dictionary rule, the shape of `captions.replace`. */
export interface BrandRule {
  readonly from: string;
  readonly to: string;
}

/** Below this whisper was unsure, so a near miss is taken as the term (plan-hints uses 0.7 for names). */
const UNSURE = 0.7;
const MAX_SPAN = 4;

function letters(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]/gu, '');
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current.push(
        Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost),
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/** Edits a near miss may have: none under 8 letters, where ordinary words sit too close. */
function allowance(target: string): number {
  if (target.length >= 12) return 2;
  return target.length >= 8 ? 1 : 0;
}

function nearMiss(span: readonly BrandWord[], target: string): boolean {
  const spoken = letters(span.map((w) => w.text).join(''));
  if (!span.some((w) => w.confidence < UNSURE) || spoken[0] !== target[0]) return false;
  return editDistance(spoken, target) <= allowance(target);
}

const bare = (w: BrandWord): string => w.text.replace(/^\p{P}+|\p{P}+$/gu, '');

const POSSESSIVE = /['’]s$/u;

/** The span without a possessive on its last word ("VDU's" → "VDU"), and that ending. */
function withoutPossessive(span: readonly BrandWord[]): { span: BrandWord[]; ending: string } {
  const last = span.at(-1);
  const bareLast = last === undefined ? '' : bare(last);
  const ending = POSSESSIVE.exec(bareLast)?.[0] ?? '';
  if (last === undefined || ending === '') return { span: [...span], ending: '' };
  const trimmed = { ...last, text: bareLast.slice(0, -ending.length) };
  return { span: [...span.slice(0, -1), trimmed], ending };
}

function matches(span: readonly BrandWord[], term: BrandTerm): boolean {
  const target = letters(term.term);
  const keys = span.map((w) => replaceWordKey(w.text)).join(' ');
  if (letters(span.map((w) => w.text).join('')) === target) return true;
  if ((term.soundsLike ?? []).some((alias) => replaceRuleKey(alias) === keys)) return true;
  return nearMiss(span, target);
}

/** A term heard here, as written ("Vidu") or possessive ("VDU's" → "Vidu's"). */
function termAt(span: readonly BrandWord[], terms: readonly BrandTerm[]): string | undefined {
  const owned = withoutPossessive(span);
  const term = terms.find((t) => matches(owned.span, t));
  if (term !== undefined) return `${term.term}${owned.ending}`;
  return owned.ending === '' ? undefined : terms.find((t) => matches(span, t))?.term;
}

function consecutive(words: readonly BrandWord[], start: number, length: number): BrandWord[] {
  const span = words.slice(start, start + length);
  const first = span[0];
  if (span.length < length || first === undefined) return [];
  return span.every((w, k) => w.i === first.i + k) ? span : [];
}

/** The first term (and span length) that matches at `start`, shortest span first. */
function matchAt(words: readonly BrandWord[], start: number, terms: readonly BrandTerm[]) {
  for (let length = 1; length <= MAX_SPAN; length++) {
    const span = consecutive(words, start, length);
    const to = span.length === 0 ? undefined : termAt(span, terms);
    if (to !== undefined) return { span, to };
  }
  return undefined;
}

/**
 * `captions.replace` rules that spell the user's brand terms right in these kept words:
 * case and spacing always ("reel smith" → "Reelsmith"), listed sound-alikes always, and a
 * near miss only where whisper was unsure. Words already spelled right get no rule. Pure.
 */
export function brandReplaceRules(req: {
  readonly words: readonly BrandWord[];
  readonly terms: readonly BrandTerm[];
}): BrandRule[] {
  const rules = new Map<string, BrandRule>();
  let start = 0;
  while (start < req.words.length) {
    const found = matchAt(req.words, start, req.terms);
    if (found === undefined) {
      start += 1;
      continue;
    }
    const from = found.span.map(bare).join(' ');
    const key = replaceRuleKey(from);
    if (from !== found.to && !rules.has(key)) rules.set(key, { from, to: found.to });
    start += found.span.length;
  }
  return [...rules.values()];
}

const termKey = (term: string): string => term.trim().normalize('NFC').toLowerCase();

/** The saved list after removing, then adding (a term again replaces it, any case), sorted. */
export function mergeBrandTerms(
  saved: readonly BrandTerm[],
  change: { readonly add?: readonly BrandTerm[]; readonly remove?: readonly string[] },
): BrandTerm[] {
  const byKey = new Map(saved.map((t) => [termKey(t.term), t]));
  for (const term of change.remove ?? []) byKey.delete(termKey(term));
  for (const term of change.add ?? []) byKey.set(termKey(term.term), term);
  return [...byKey.values()].sort((a, b) => termKey(a.term).localeCompare(termKey(b.term)));
}
