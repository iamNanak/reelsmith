import { replaceWordKey } from '@reelsmith/schema';

/**
 * The default curse-word list: strong profanity only (no mild words like "damn"), in English
 * and common Hinglish, romanised and in Devanagari. An entry ending in `*` also matches every
 * word that starts with it ("fuck*" → "fucking"); other entries match whole words. Words that
 * are also names or ordinary words ("Randi", "Lauda", "Dick") are left out on purpose.
 */
export const DEFAULT_CENSOR_WORDS: readonly string[] = [
  'fuck*',
  'motherfuck*',
  'shit',
  'shits',
  'shitty',
  'shithead*',
  'bullshit*',
  'bitch*',
  'bastard*',
  'asshole*',
  'arsehole*',
  'cunt*',
  'dickhead*',
  'wanker*',
  'twat*',
  'wtf',
  'stfu',
  'chutiya*',
  'chutiye*',
  'chutia*',
  'madarchod*',
  'maderchod*',
  'behenchod*',
  'bhenchod*',
  'benchod*',
  'bhosdi*',
  'bhosda*',
  'bsdk',
  'gandu*',
  'gaandu*',
  'lavda',
  'lawda',
  'lodu',
  'harami*',
  'haramkhor*',
  'चूतिया*',
  'चुतिया*',
  'मादरचोद*',
  'बहनचोद*',
  'भेनचोद*',
  'भोसड़ी*',
  'भोसडी*',
  'गांडू*',
  'गाँडू*',
  'लौड़ा*',
  'रंडी*',
  'हरामी*',
  'हरामखोर*',
];

/** Which words to hide: the default list or not, plus the user's own (`act*` for a prefix). */
export interface CensorList {
  readonly defaults: boolean;
  readonly words: readonly string[];
}

export interface CensorWord {
  readonly i: number;
  readonly text: string;
}

/** whisper sometimes masks profanity itself ("f***", "f**king"). */
const ALREADY_MASKED = /\p{L}\*+/u;

interface Matcher {
  readonly exact: ReadonlySet<string>;
  readonly prefixes: readonly string[];
}

function matcherFor(list: CensorList): Matcher {
  const entries = [...(list.defaults ? DEFAULT_CENSOR_WORDS : []), ...list.words];
  const exact = new Set<string>();
  const prefixes: string[] = [];
  for (const entry of entries) {
    const key = replaceWordKey(entry.replace(/\*+$/u, ''));
    if (key === '') continue;
    if (entry.trim().endsWith('*')) prefixes.push(key);
    else exact.add(key);
  }
  return { exact, prefixes };
}

function isCensored(matcher: Matcher, word: CensorWord, defaults: boolean): boolean {
  if (defaults && ALREADY_MASKED.test(word.text)) return true;
  const key = replaceWordKey(word.text);
  return matcher.exact.has(key) || matcher.prefixes.some((prefix) => key.startsWith(prefix));
}

/** Transcript indexes of the words to hide, in order. Pure; never an LLM. */
export function findCensoredWords(words: readonly CensorWord[], list: CensorList): number[] {
  const matcher = matcherFor(list);
  return words.filter((word) => isCensored(matcher, word, list.defaults)).map((word) => word.i);
}

const SEGMENTER = new Intl.Segmenter('und', { granularity: 'grapheme' });
const EDGES = /^(\p{P}*)(.*?)(\p{P}*)$/su;

/** "fucking," → "f******,": first letter kept, the rest starred, edge punctuation kept. */
export function maskWord(text: string): string {
  if (ALREADY_MASKED.test(text)) return text;
  const [, lead = '', core = '', trail = ''] = EDGES.exec(text) ?? [];
  const letters = [...SEGMENTER.segment(core)].map((part) => part.segment);
  const [first] = letters;
  if (first === undefined) return text;
  return `${lead}${first}${'*'.repeat(Math.max(1, letters.length - 1))}${trail}`;
}
