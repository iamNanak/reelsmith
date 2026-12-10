// Ported from 0xpratzyy/subtle (scripts/spoken_numbers.py), MIT licence.
// Copyright (c) 2026 Refs (refs.video). Modified by Reelsmith.

/**
 * The words spoken numbers are made of, keyed as `numberKey` writes them: lower case, NFC, and
 * without the Devanagari nukta, so "हज़ार" and "हजार" are one key.
 */

const ENGLISH_ONES = [
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen',
  'fifteen sixteen seventeen eighteen nineteen',
]
  .join(' ')
  .split(' ');

const DEVANAGARI_ONES: Readonly<Record<string, number>> = {
  एक: 1,
  दो: 2,
  तीन: 3,
  चार: 4,
  पांच: 5,
  पाँच: 5,
  छह: 6,
  छः: 6,
  सात: 7,
  आठ: 8,
  नौ: 9,
  दस: 10,
  ग्यारह: 11,
  बारह: 12,
  तेरह: 13,
  चौदह: 14,
  पंद्रह: 15,
  सोलह: 16,
  सत्रह: 17,
  अठारह: 18,
  उन्नीस: 19,
};

/** Whole numbers under 20 (English and Devanagari Hindi). */
export const ONES: Readonly<Record<string, number>> = {
  ...Object.fromEntries(ENGLISH_ONES.map((word, value) => [word, value])),
  ...DEVANAGARI_ONES,
};

/** Round tens; Hindi has its own word for every number, these are the common ones. */
export const TENS: Readonly<Record<string, number>> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fourty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  बीस: 20,
  पच्चीस: 25,
  तीस: 30,
  चालीस: 40,
  पचास: 50,
  साठ: 60,
  सत्तर: 70,
  अस्सी: 80,
  नब्बे: 90,
};

/** Hinglish ones, read only in front of a multiplier, currency or percent word ("do lakh"). */
export const ROMAN_HINDI_ONES: Readonly<Record<string, number>> = {
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  bees: 20,
  pachas: 50,
  pachaas: 50,
};

/** Fractions said as one word ("dedh lakh" is 1.5 lakh), also only in front of a multiplier. */
export const FRACTION_WORDS: Readonly<Record<string, number>> = {
  dedh: 1.5,
  dhai: 2.5,
  डेढ: 1.5,
  ढाई: 2.5,
};

/** Multipliers written out in digits: "5 thousand" → "5,000", "15 lakh" → "15,00,000". */
export const DIGIT_MULTIPLIERS: Readonly<Record<string, number>> = {
  hundred: 100,
  sau: 100,
  सौ: 100,
  thousand: 1000,
  hazaar: 1000,
  hazar: 1000,
  हजार: 1000,
  lakh: 100_000,
  lakhs: 100_000,
  lac: 100_000,
  lacs: 100_000,
  लाख: 100_000,
};

/** Multipliers kept as a word, because "$5 million" reads better than a row of zeros. */
export const WORD_MULTIPLIERS: Readonly<Record<string, string>> = {
  million: 'million',
  billion: 'billion',
  trillion: 'trillion',
  crore: 'crore',
  crores: 'crore',
  karod: 'crore',
  cr: 'crore',
  करोड: 'crore',
};

/** Multipliers that make an amount Indian (lakh and crore group digits as 15,00,000). */
export const INDIAN_MULTIPLIERS: ReadonlySet<string> = new Set(['crore', 'lakh']);

/** Currency words after a number. */
export const CURRENCY_WORDS: Readonly<Record<string, string>> = {
  dollar: '$',
  dollars: '$',
  bucks: '$',
  usd: '$',
  rupee: '₹',
  rupees: '₹',
  rupaye: '₹',
  rupay: '₹',
  rupiya: '₹',
  rupaiye: '₹',
  inr: '₹',
  rs: '₹',
  रुपये: '₹',
  रुपए: '₹',
  रुपया: '₹',
  रुपयों: '₹',
  euro: '€',
  euros: '€',
  pound: '£',
  pounds: '£',
};

/** Currency words in front of a number ("Rs 500", "rupees 500"). */
export const CURRENCY_PREFIXES: Readonly<Record<string, string>> = {
  rs: '₹',
  inr: '₹',
  usd: '$',
  rupees: '₹',
};

export const CURRENCY_SIGNS = '$₹€£';

export const PERCENT_WORDS: ReadonlySet<string> = new Set([
  'percent',
  'percentage',
  'pct',
  'प्रतिशत',
  'परसेंट',
  'pratishat',
]);

/** Units a number never leaves: "40 minutes" stays on one line and one page. */
export const UNIT_WORDS: ReadonlySet<string> = new Set(
  [
    'second seconds minute minutes hour hours day days week weeks month months year years',
    'km kms kilometre kilometres kilometer kilometers mile miles kg kgs kilo kilos',
    'metre metres meter meters feet foot inch inches',
    'सेकंड मिनट घंटा घंटे दिन हफ्ते महीना महीने साल किलो',
  ]
    .join(' ')
    .split(' '),
);

/** Words between the two ends of a range: "ten to twenty percent", "do se teen lakh". */
export const RANGE_WORDS: ReadonlySet<string> = new Set(['to', 'se', 'से']);

/** "a hundred", "a thousand", "ek lakh": the article reads as one. */
export const ONE_ARTICLES: ReadonlySet<string> = new Set(['a', 'ek', 'एक']);

/** A number's key: lower case, NFC, without the Devanagari nukta. */
export function numberKey(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/़/gu, '');
}
