/**
 * Reads numbers the way a transcript writes them: "3.2", "$2,000", "68%", "10k", "3x",
 * "three point two million", "a hundred", "twenty five percent". Pure.
 */

/** A number found in the transcript. `length` is how many words it took. */
export interface SpokenNumber {
  readonly value: number;
  readonly length: number;
  readonly percent: boolean;
  readonly currency: boolean;
  /** "3x", "three times". */
  readonly multiplier: boolean;
  /** A bare four-digit 1900–2099 ("2019"). */
  readonly year: boolean;
  /** Written in words ("three"), not digits. */
  readonly spelled: boolean;
}

const ONES: Readonly<Record<string, number>> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const SCALES: Readonly<Record<string, number>> = {
  thousand: 1e3,
  million: 1e6,
  billion: 1e9,
  trillion: 1e12,
  k: 1e3,
  mn: 1e6,
  bn: 1e9,
};

const SUFFIXES: Readonly<Record<string, number>> = { k: 1e3, m: 1e6, b: 1e9, bn: 1e9 };

const CURRENCY_WORDS = new Set(['dollars', 'dollar', 'bucks', 'rupees', 'euros', 'pounds', 'yen']);

const DIGITS = /^([$€£₹¥])?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(k|m|bn|b|x|%)?$/u;

/** Lower-cases a transcript word and strips the punctuation around it ("2,000." → "2,000"). */
export function normalizeWord(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^["'“‘(]+/u, '')
    .replace(/[.,!?;:"'”’)]+$/u, '');
}

interface Core {
  readonly value: number;
  readonly length: number;
  readonly flags: Partial<Pick<SpokenNumber, 'percent' | 'currency' | 'multiplier'>>;
  readonly plain: boolean;
  readonly spelled: boolean;
}

function readDigits(word: string): Core | undefined {
  const match = DIGITS.exec(word);
  if (match === null) return undefined;
  const [, symbol, whole = '', fraction = '', suffix = ''] = match;
  const base = Number(`${whole.replaceAll(',', '')}${fraction}`);
  const flags = {
    currency: symbol !== undefined,
    percent: suffix === '%',
    multiplier: suffix === 'x',
  };
  const value = base * (SUFFIXES[suffix] ?? 1);
  const plain = symbol === undefined && suffix === '' && fraction === '' && !whole.includes(',');
  return { value, length: 1, flags, plain, spelled: false };
}

function readDecimals(words: readonly string[], at: number): { fraction: number; length: number } {
  let digits = '';
  let k = at;
  while (
    k < words.length &&
    ONES[words[k] ?? ''] !== undefined &&
    (ONES[words[k] ?? ''] ?? 10) < 10
  ) {
    digits += String(ONES[words[k] ?? '']);
    k++;
  }
  return digits === ''
    ? { fraction: 0, length: 0 }
    : { fraction: Number(`0.${digits}`), length: k - at };
}

/** "twenty-five" → 25. */
function hyphenated(word: string): number | undefined {
  const parts = word.split('-').map((part) => ONES[part]);
  if (parts.length < 2 || parts.some((part) => part === undefined)) return undefined;
  return parts.reduce<number>((sum, part) => sum + (part ?? 0), 0);
}

interface SpelledState {
  total: number;
  current: number;
  seen: boolean;
}

type SpelledRule = (state: SpelledState, word: string, next: string | undefined) => boolean;

const isScale = (word: string | undefined): boolean =>
  word === 'hundred' || SCALES[word ?? ''] !== undefined;

/** Each rule reads one kind of word and says whether it did. */
const SPELLED_RULES: readonly SpelledRule[] = [
  (state, word) => {
    const one = ONES[word] ?? hyphenated(word);
    if (one !== undefined) state.current += one;
    return one !== undefined;
  },
  (state, word) => {
    if (word !== 'hundred' || !state.seen) return false;
    state.current = Math.max(1, state.current) * 100;
    return true;
  },
  (state, word) => {
    const scale = SCALES[word];
    if (scale === undefined || !state.seen) return false;
    state.total += Math.max(1, state.current) * scale;
    state.current = 0;
    return true;
  },
  // "a hundred", "a million": the article counts as one.
  (state, word, next) => {
    if ((word !== 'a' && word !== 'an') || state.seen || !isScale(next)) return false;
    state.current = 1;
    return true;
  },
  // "two hundred and fifty"
  (state, word, next) => word === 'and' && state.seen && ONES[next ?? ''] !== undefined,
];

/** Reads one spelled word into the state; false at the first word that is not a number. */
function spelledStep(state: SpelledState, word: string, next: string | undefined): boolean {
  const read = SPELLED_RULES.some((rule) => rule(state, word, next));
  if (read) state.seen = true;
  return read;
}

/** "… point two million": decimals and a scale after a spelled whole number. */
function readPoint(
  words: readonly string[],
  at: number,
  whole: number,
): { value: number; end: number } {
  const decimals = words[at] === 'point' ? readDecimals(words, at + 1) : { fraction: 0, length: 0 };
  if (decimals.length === 0) return { value: whole, end: at };
  const end = at + 1 + decimals.length;
  const scale = SCALES[words[end] ?? ''];
  const value = (whole + decimals.fraction) * (scale ?? 1);
  return { value, end: scale === undefined ? end : end + 1 };
}

function readSpelled(words: readonly string[], at: number): Core | undefined {
  const state: SpelledState = { total: 0, current: 0, seen: false };
  let k = at;
  while (k < words.length && spelledStep(state, words[k] ?? '', words[k + 1])) k++;
  if (k === at) return undefined;
  const { value, end } = readPoint(words, k, state.total + state.current);
  return { value, length: end - at, flags: {}, plain: false, spelled: true };
}

type UnitFlag = 'percent' | 'multiplier' | 'currency';

/** A word after a number that says what it counts. */
function unitWord(word: string | undefined): UnitFlag | undefined {
  if (word === 'percent' || word === '%') return 'percent';
  if (word === 'x' || word === 'times') return 'multiplier';
  return CURRENCY_WORDS.has(word ?? '') ? 'currency' : undefined;
}

function isYear(core: Core, value: number, length: number): boolean {
  return core.plain && length === 1 && Number.isInteger(value) && value >= 1900 && value <= 2099;
}

/** Scale, percent, multiplier and currency words after the number itself. */
function readTail(words: readonly string[], core: Core, at: number): SpokenNumber {
  let k = at + core.length;
  const scale = core.spelled ? undefined : SCALES[words[k] ?? ''];
  const value = core.value * (scale ?? 1);
  if (scale !== undefined) k++;
  const unit = unitWord(words[k]);
  if (unit !== undefined) k++;
  const flags = { ...core.flags, ...(unit === undefined ? {} : { [unit]: true }) };
  return {
    value,
    length: k - at,
    percent: flags.percent === true,
    currency: flags.currency === true,
    multiplier: flags.multiplier === true,
    year: isYear(core, value, k - at),
    spelled: core.spelled,
  };
}

/** The number starting at words[at] (normalised words), or undefined when there is none. */
export function readNumber(words: readonly string[], at: number): SpokenNumber | undefined {
  const word = words[at] ?? '';
  const core = readDigits(word) ?? readSpelled(words, at);
  return core === undefined ? undefined : readTail(words, core, at);
}
