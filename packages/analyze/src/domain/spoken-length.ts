/**
 * How many words a written token takes to say aloud, for the story reading pace. A plain word
 * is one; numbers are read out ("1,250" → "one thousand two hundred fifty" = 5, "2026" →
 * "twenty twenty-six" = 2, "40%" → 2, "$3.5M" → 5); punctuation and emoji alone take none.
 * Hyphenated numbers count as one word ("twenty-six"), as word counts usually do.
 */

const DEVANAGARI_DIGITS = /[०-९]/g;
const HAS_SPEAKABLE = /[\p{L}\p{N}]/u;
const NUMBER =
  /^([$₹€£¥]?)(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.(\d+))?(%|x|k|m|mn|bn|b|cr|st|nd|rd|th|s)?$/i;
const SCALES = [
  { size: 1e12, words: 1 },
  { size: 1e9, words: 1 },
  { size: 1e6, words: 1 },
  { size: 1e3, words: 1 },
] as const;
const MAX_READ_AS_NUMBER = 1e15;

/** Suffixes that are read as a word of their own ("40%" → "forty percent"). */
const SPOKEN_SUFFIXES = new Set(['%', 'x', 'k', 'm', 'mn', 'bn', 'b', 'cr']);

function toAsciiDigits(text: string): string {
  return text.replace(DEVANAGARI_DIGITS, (digit) =>
    String((digit.codePointAt(0) ?? 0x0966) - 0x0966),
  );
}

/** Words for a whole number below 1000: "seven" 1, "forty-two" 1, "three hundred five" 3. */
function belowThousand(n: number): number {
  if (n < 100) {
    return 1;
  }
  const rest = n % 100;
  return 2 + (rest === 0 ? 0 : 1);
}

/** English words for a whole number, read the long way ("one million two hundred …"). */
export function integerWordCount(n: number): number {
  if (n === 0) {
    return 1;
  }
  let count = 0;
  let rest = n;
  for (const scale of SCALES) {
    const chunk = Math.floor(rest / scale.size);
    if (chunk > 0) {
      count += integerWordCount(chunk) + scale.words;
      rest -= chunk * scale.size;
    }
  }
  return rest > 0 ? count + belowThousand(rest) : count;
}

/** "1999" → "nineteen ninety-nine" (2), "2005" → "two thousand five" (3), "1900" → 2. */
function yearWordCount(n: number): number {
  if (n >= 2000 && n < 2010) {
    return n === 2000 ? 2 : 3;
  }
  const low = n % 100;
  return low > 0 && low < 10 ? 3 : 2;
}

function looksLikeYear(digits: string, plain: boolean): boolean {
  const n = Number(digits);
  return plain && /^\d{4}$/.test(digits) && n >= 1100 && n < 2100;
}

interface NumberParts {
  readonly currency: string;
  readonly whole: string;
  readonly decimals: string;
  readonly suffix: string;
}

function wholeWordCount(parts: NumberParts): number {
  const digits = parts.whole.replace(/,/g, '');
  const plain = parts.currency === '' && parts.decimals === '' && !parts.whole.includes(',');
  if (looksLikeYear(digits, plain && ['', 's'].includes(parts.suffix))) {
    return yearWordCount(Number(digits));
  }
  const n = Number(digits);
  // "007" and very long digit strings are read digit by digit.
  const digitByDigit = (digits.length > 1 && digits.startsWith('0')) || n >= MAX_READ_AS_NUMBER;
  return digitByDigit ? digits.length : integerWordCount(n);
}

function numberWordCount(parts: NumberParts): number {
  const decimals = parts.decimals === '' ? 0 : 1 + parts.decimals.length;
  const currency = parts.currency === '' ? 0 : 1;
  const suffix = SPOKEN_SUFFIXES.has(parts.suffix.toLowerCase()) ? 1 : 0;
  return wholeWordCount(parts) + decimals + currency + suffix;
}

function readNumber(text: string): number | undefined {
  const match = NUMBER.exec(text);
  if (match === null) {
    return undefined;
  }
  const [, currency = '', whole = '', decimals = '', suffix = ''] = match;
  return numberWordCount({ currency, whole, decimals, suffix });
}

/** One piece of a token between separators: a number, a word, or a mix ("COVID19" → 2). */
function pieceWordCount(piece: string): number {
  const bare = piece.replace(/^[^\p{L}\p{N}$₹€£¥]+|[^\p{L}\p{N}%]+$/gu, '');
  if (!HAS_SPEAKABLE.test(bare)) {
    return 0;
  }
  const asNumber = readNumber(bare);
  if (asNumber !== undefined) {
    return asNumber;
  }
  const runs = bare.match(/\d+|[^\d]+/g) ?? [];
  return runs.reduce((sum, run) => sum + (/^\d+$/.test(run) ? (readNumber(run) ?? 1) : 1), 0);
}

/**
 * Spoken length of one whitespace-free token, in words. Pieces joined by "-", "–", "—" or
 * "/" are counted apart ("state-of-the-art" → 4, "24/7" → 2); a dash between two numbers is
 * read "to" ("2019–2026" → 5).
 */
export function spokenWordCount(token: string): number {
  const text = toAsciiDigits(token.normalize('NFC'));
  if (!HAS_SPEAKABLE.test(text)) {
    return 0;
  }
  const pieces = text.split(/([-–—/])/);
  let count = 0;
  for (let k = 0; k < pieces.length; k += 2) {
    count += pieceWordCount(pieces[k] ?? '');
    const separator = pieces[k + 1];
    if (separator !== undefined && separator !== '/' && isRange(pieces, k)) {
      count += 1;
    }
  }
  return Math.max(count, 1);
}

function isRange(pieces: readonly string[], k: number): boolean {
  const isNumber = (piece: string | undefined): boolean => /^\d/.test(piece ?? '');
  return isNumber(pieces[k]) && isNumber(pieces[k + 2]);
}
