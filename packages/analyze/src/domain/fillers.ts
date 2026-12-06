import type { TranscriptWord } from '@reelsmith/schema';

/**
 * Hesitation sounds only. Discourse words ("like", "you know", "matlab") are often real
 * speech, so they are left for the agent to judge from the transcript.
 */
const LATIN_HESITATIONS: readonly RegExp[] = [
  /^u+m+$/,
  /^u+h+m*$/,
  /^h+m+$/,
  /^m{2,}$/,
  /^e+r+m*$/,
  /^a+h+$/,
];

const LEXICON: Readonly<Record<string, readonly RegExp[]>> = {
  hi: [/^अं$/, /^उं$/, /^ऊं$/, /^उ(म्)*म$/, /^ह(म्)*म$/, /^हं$/],
};

function key(text: string): string {
  return text.toLocaleLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, '');
}

function baseLanguage(tag: string): string {
  return tag.split('-')[0] ?? tag;
}

/** Marks hesitation sounds for the language (BCP-47, e.g. "en", "hi", "hi-Latn"). */
export function markFillers(words: readonly TranscriptWord[], language: string): TranscriptWord[] {
  const patterns = [...LATIN_HESITATIONS, ...(LEXICON[baseLanguage(language)] ?? [])];
  return words.map((word) => {
    const text = key(word.text);
    return { ...word, filler: patterns.some((pattern) => pattern.test(text)) };
  });
}

/** Languages whisper reports whose usual script is not Latin. */
const NON_LATIN_DEFAULT = new Set([
  'hi',
  'mr',
  'ne',
  'bn',
  'pa',
  'gu',
  'ta',
  'te',
  'kn',
  'ml',
  'ur',
]);
const LATIN_WORD = /^[^\p{L}]*\p{Script=Latin}/u;
const HAS_LETTER = /\p{L}/u;

/**
 * BCP-47 tag for the transcript. Whisper says "hi" for Hindi in either script; when most
 * words are in Latin script, it is romanised Hindi ("hi-Latn"), which captions must not transliterate.
 */
export function languageTag(whisperLanguage: string, texts: readonly string[]): string {
  if (whisperLanguage.length < 2) {
    return 'und';
  }
  if (!NON_LATIN_DEFAULT.has(whisperLanguage)) {
    return whisperLanguage;
  }
  const lettered = texts.filter((text) => HAS_LETTER.test(text));
  const latin = lettered.filter((text) => LATIN_WORD.test(text)).length;
  return latin > lettered.length / 2 ? `${whisperLanguage}-Latn` : whisperLanguage;
}
