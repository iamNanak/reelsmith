// Ported from 0xpratzyy/subtle (scripts/spoken_numbers.py, normalise_numbers), MIT licence.
// Copyright (c) 2026 Refs (refs.video). Modified by Reelsmith.
import { formatNumber, type FormatRules } from './spoken-number-format.js';
import {
  CURRENCY_PREFIXES,
  CURRENCY_SIGNS,
  CURRENCY_WORDS,
  DIGIT_MULTIPLIERS,
  ONES,
  PERCENT_WORDS,
  RANGE_WORDS,
  TENS,
  UNIT_WORDS,
  WORD_MULTIPLIERS,
  numberKey,
} from './spoken-number-lexicon.js';
import { parseDigits, readNumber, type NumberRead } from './spoken-number-read.js';

/**
 * Spoken numbers as caption text: "five thousand dollars" → "$5,000", "forty percent" → "40%",
 * "fifteen lakh rupees" → "₹15,00,000", "ten to twenty percent" → "10–20%". Each span covers
 * the words it replaces (`start` to `end`, exclusive), so the caption shows the amount as one
 * unit that is never split across lines or pages, while the words keep their own timings.
 */
export interface NumberSpan {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface NumberOptions {
  /** The transcript's language; Hindi groups every amount the Indian way. */
  readonly language?: string;
}

interface Parts {
  readonly lead: string;
  readonly core: string;
  readonly trail: string;
}

interface Scan {
  readonly parts: readonly Parts[];
  /** Number keys of the cores; an opening may rewrite one ("$5" → "5", "a" → "one"). */
  readonly keys: string[];
  readonly hindi: boolean;
}

const LEAD = /^[^\p{L}\p{M}\p{N}$₹€£]+/u;
const TRAIL = /[^\p{L}\p{M}\p{N}%]+$/u;
const PAUSE_MARK = /[.,!?;:…।]/u;
const GLUED = /^([$₹€£]?)(\d[\d,]*(?:\.\d+)?)(%|x|k|K|M|B)?$/u;

function splitCore(text: string): Parts {
  const lead = LEAD.exec(text)?.[0] ?? '';
  const rest = text.slice(lead.length);
  const trail = TRAIL.exec(rest)?.[0] ?? '';
  return { lead, core: rest.slice(0, rest.length - trail.length), trail };
}

/** No sentence or clause mark between word `a` and word `b`. */
function closed(scan: Scan, a: number, b: number): boolean {
  for (let k = a; k < b; k += 1) {
    if (PAUSE_MARK.test(scan.parts[k]?.trail ?? '') || (scan.parts[k + 1]?.lead ?? '') !== '') {
      return false;
    }
  }
  return true;
}

const key = (scan: Scan, at: number) => scan.keys[at] ?? '';
const isNumberWord = (word: string) =>
  parseDigits(word) !== undefined || word in ONES || word in TENS;

interface Opening {
  readonly sign: string;
  readonly from: number;
}

/** "Rs 500", "rupees 500": a currency word in front of a number. */
function currencyPrefix(scan: Scan, at: number): Opening | undefined {
  const prefix = CURRENCY_PREFIXES[key(scan, at).replace(/\.$/u, '')];
  const number = closed(scan, at, at + 1) && isNumberWord(key(scan, at + 1));
  return prefix !== undefined && number ? { sign: prefix, from: at + 1 } : undefined;
}

/** "$5000", "₹500": a sign glued to the digits; the key keeps only the digits. */
function gluedSign(scan: Scan, at: number): Opening | undefined {
  const core = scan.parts[at]?.core ?? '';
  const sign = core.slice(0, 1);
  const signed = sign !== '' && CURRENCY_SIGNS.includes(sign);
  if (!signed || parseDigits(core.slice(1)) === undefined) return undefined;
  scan.keys[at] = core.slice(1);
  return { sign, from: at };
}

/** "a thousand", "a million dollars": the article reads as one. */
function articleAsOne(scan: Scan, at: number): void {
  if (key(scan, at) !== 'a') return;
  const next = key(scan, at + 1);
  const big = next in WORD_MULTIPLIERS && key(scan, at + 2) in CURRENCY_WORDS;
  const reach = closed(scan, at, at + (big ? 2 : 1));
  if (reach && (next in DIGIT_MULTIPLIERS || big)) scan.keys[at] = 'one';
}

/** A currency sign in front ("Rs 500", "$5000") or "a" read as one ("a thousand"). */
function opening(scan: Scan, at: number): Opening {
  const signed = currencyPrefix(scan, at) ?? gluedSign(scan, at);
  if (signed !== undefined) return signed;
  articleAsOne(scan, at);
  return { sign: '', from: at };
}

/** The number at `from`, cut short where a clause mark falls inside it. */
function readClosed(scan: Scan, from: number): NumberRead | undefined {
  const read = readNumber(scan.keys, from);
  if (read === undefined) return undefined;
  let end = read.end;
  while (end - 1 > from && !closed(scan, from, end - 1)) end -= 1;
  return end === read.end ? read : readNumber(scan.keys.slice(0, end), from);
}

interface After {
  readonly end: number;
  readonly sign?: string;
  readonly suffix?: string;
  readonly unit?: string;
}

/** How many words say "percent" at `at` ("percent", "per cent"); 0 for none. */
function percentWords(scan: Scan, at: number): number {
  if (PERCENT_WORDS.has(key(scan, at))) return 1;
  const pair = key(scan, at) === 'per' && key(scan, at + 1) === 'cent';
  return pair && closed(scan, at, at + 1) ? 2 : 0;
}

/** What follows the number: a currency word, a percent word or a unit. */
function after(scan: Scan, end: number): After {
  if (end >= scan.keys.length || !closed(scan, end - 1, end)) return { end };
  const next = key(scan, end);
  const sign = CURRENCY_WORDS[next];
  if (sign !== undefined) return { end: end + 1, sign };
  const percent = percentWords(scan, end);
  if (percent > 0) return { end: end + percent, suffix: '%' };
  if (UNIT_WORDS.has(next)) return { end: end + 1, unit: scan.parts[end]?.core ?? next };
  return { end };
}

interface Amount {
  readonly start: number;
  readonly sign: string;
  readonly first: NumberRead;
  readonly second?: NumberRead;
  readonly tail: After;
}

/** "ten to twenty percent": the second end, when the range carries a unit, sign or multiplier. */
function ranged(scan: Scan, amount: Amount): Amount {
  const at = amount.first.end;
  if (!RANGE_WORDS.has(key(scan, at)) || !closed(scan, at - 1, at + 1)) return amount;
  const second = readClosed(scan, at + 1);
  if (second === undefined) return amount;
  const tail = after(scan, second.end);
  const marked = amount.sign !== '' || tail.sign !== undefined || tail.suffix !== undefined;
  const scaled = second.big !== undefined || second.multiplier !== undefined;
  return marked || tail.unit !== undefined || scaled ? { ...amount, second, tail } : amount;
}

/** Whether the words are worth rewriting: small spelled numbers alone stay words. */
function rewrites(amount: Amount): boolean {
  const { first, second, tail } = amount;
  const sign = amount.sign !== '' || tail.sign !== undefined || tail.suffix !== undefined;
  if (sign || second !== undefined || first.big !== undefined) return true;
  const smallWord = first.spelled && first.used === 1 && first.value < 10;
  if (tail.unit !== undefined) return !smallWord;
  return first.used >= 2 || !first.spelled;
}

function signOf(amount: Amount): string {
  return amount.sign !== '' ? amount.sign : (amount.tail.sign ?? '');
}

function bigOf(amount: Amount): string | undefined {
  return amount.second?.big ?? amount.first.big;
}

/** No sign, percent or kept multiplier: a bare number, which may be a year. */
function isPlain(amount: Amount): boolean {
  return signOf(amount) === '' && amount.tail.suffix === undefined && bigOf(amount) === undefined;
}

function isIndian(scan: Scan, amount: Amount): boolean {
  const { first, second } = amount;
  return signOf(amount) === '₹' || scan.hindi || first.indian || second?.indian === true;
}

function rulesFor(scan: Scan, amount: Amount): FormatRules {
  const { first } = amount;
  const core = scan.parts[amount.start]?.core ?? '';
  const bareDigits = !first.spelled && !core.includes(',');
  const money = signOf(amount) !== '' && amount.tail.suffix === undefined;
  return {
    indian: isIndian(scan, amount),
    yearOk: isPlain(amount) && (first.isYear || first.spelled || bareDigits),
    money: money && bigOf(amount) === undefined,
  };
}

/** The number, or both ends of a range: "5" in "five to ten thousand" reads as 5,000. */
function valueText(amount: Amount, rules: FormatRules): string {
  const { first, second } = amount;
  if (second === undefined) return formatNumber(first.value, rules);
  const scale = second.multiplier;
  const low = scale !== undefined && first.multiplier === undefined && first.value < scale;
  const from = formatNumber(low ? first.value * scale : first.value, rules);
  return `${from}–${formatNumber(second.value, rules)}`;
}

function amountText(scan: Scan, amount: Amount): string {
  const big = amount.second?.big ?? amount.first.big;
  const words = big === undefined ? '' : ` ${big}`;
  const unit = amount.tail.unit === undefined ? '' : ` ${amount.tail.unit}`;
  const value = valueText(amount, rulesFor(scan, amount));
  return `${signOf(amount)}${value}${words}${amount.tail.suffix ?? ''}${unit}`;
}

/** The sign, digits and suffix of one token like "10%", "5000" or "$3.5". */
function gluedParts(core: string) {
  const match = GLUED.exec(core);
  if (match === null) return undefined;
  const [, sign = '', digits = '', suffix = ''] = match;
  const value = parseDigits(digits);
  return value === undefined ? undefined : { sign, digits, suffix, value };
}

/** "10%", "5000", "$3.5": one token whose digits only need grouping. */
function gluedSpan(scan: Scan, at: number): NumberSpan | undefined {
  const parts = scan.parts[at];
  const glued = gluedParts(parts?.core ?? '');
  if (parts === undefined || glued === undefined) return undefined;
  const { sign, digits, suffix } = glued;
  const plain = sign === '' && suffix === '';
  const rules = {
    indian: sign === '₹' || scan.hindi,
    yearOk: plain && !digits.includes(','),
    money: sign !== '' && suffix === '',
  };
  const text = `${parts.lead}${sign}${formatNumber(glued.value, rules)}${suffix}${parts.trail}`;
  return { start: at, end: at + 1, text };
}

function spanAt(scan: Scan, at: number): NumberSpan | undefined {
  const open = opening(scan, at);
  const first = readClosed(scan, open.from);
  if (first === undefined) return gluedSpan(scan, at);
  const amount = ranged(scan, { start: at, sign: open.sign, first, tail: after(scan, first.end) });
  if (!rewrites(amount)) return undefined;
  const end = amount.tail.end;
  const lead = scan.parts[at]?.lead ?? '';
  const trail = scan.parts[end - 1]?.trail ?? '';
  return { start: at, end, text: `${lead}${amountText(scan, amount)}${trail}` };
}

/** Number spans in a run of words, in order and never overlapping. */
export function findNumberSpans(
  texts: readonly string[],
  options: NumberOptions = {},
): NumberSpan[] {
  const parts = texts.map(splitCore);
  const hindi = (options.language ?? '').toLowerCase().startsWith('hi');
  const scan = { parts, keys: parts.map((part) => numberKey(part.core)), hindi };
  const spans: NumberSpan[] = [];
  let at = 0;
  while (at < texts.length) {
    const span = spanAt(scan, at);
    const changed = span !== undefined && (span.end - span.start > 1 || span.text !== texts[at]);
    if (changed) spans.push(span);
    at = changed ? span.end : at + 1;
  }
  return spans;
}
