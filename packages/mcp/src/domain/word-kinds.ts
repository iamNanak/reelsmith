import type { TranscriptWord } from '@reelsmith/schema';

/** English glue words: never worth emphasis or a featured cue on their own. */
const STOPWORDS = new Set(
  `a an the and or but so if then than that this these those there here it its it's itself
  is are was were be been being am do does did done doing have has had having get gets got
  of on in at to from by for with about into onto over under up down out off as via per
  i me my we our you your he him his she her they them their who whom whose which what when
  where why how not no nor just only also very really basically actually literally even still
  can could will would shall should may might must let lets let's here's that's there's
  all any each every some such own same other more most much many few one's oh ok okay yeah
  one like well now ever again too yet both either neither because while though although until
  don't doesn't didn't isn't aren't wasn't weren't can't won't i'm you're we're they're it'll`
    .split(/\s+/u)
    .filter((word) => word !== ''),
);

const NUMBER_WORDS = new Set(
  `zero two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen
  sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety
  hundred thousand million billion trillion first second third half double triple percent`
    .split(/\s+/u)
    .filter((word) => word !== ''),
);

const EDGE_PUNCTUATION = /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu;
const SENTENCE_END = /[.!?…]["')\]]*$/u;
const HAS_DIGIT = /\p{Nd}/u;
const STARTS_UPPER = /^\p{Lu}/u;

/** The word as shown in hints: no edge punctuation, case kept ("brutal." → "brutal"). */
export function cleanWord(text: string): string {
  return text.normalize('NFC').replace(/^\p{P}+|\p{P}+$/gu, '');
}

/** Lower case, no edge punctuation: "Dwe," → "dwe". */
export function bareWord(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(EDGE_PUNCTUATION, '');
}

/** True for a glue word ("the", "its", "on", "gets"), and for words with no letters or digits. */
export function isGlueWord(text: string): boolean {
  const bare = bareWord(text);
  return bare === '' || STOPWORDS.has(bare);
}

/** True when every word of a phrase is glue ("ON THE" but not "THE FIGHT"). */
export function isGluePhrase(text: string): boolean {
  return text.trim().split(/\s+/u).every(isGlueWord);
}

/** Digits ("15", "100-minute", "$5T") or a number word ("hundred"). */
export function isNumberWord(text: string): boolean {
  return HAS_DIGIT.test(text) || NUMBER_WORDS.has(bareWord(text));
}

export function endsSentence(text: string): boolean {
  return SENTENCE_END.test(text.trim());
}

/**
 * A capitalised word that does not start a sentence ("China", "VDU"); the first word of the
 * clip and words after a full stop are capitalised anyway, so they do not count.
 */
export function isProperNoun(words: readonly TranscriptWord[], index: number): boolean {
  const word = words[index];
  if (word === undefined || isGlueWord(word.text)) return false;
  if (!STARTS_UPPER.test(word.text.replace(EDGE_PUNCTUATION, ''))) return false;
  const previous = words[index - 1];
  return previous !== undefined && !endsSentence(previous.text);
}

/** A word worth showing: not glue, not a filler, at least 3 letters or a number. */
export function isContentWord(word: TranscriptWord): boolean {
  if (word.filler || isGlueWord(word.text)) return false;
  return isNumberWord(word.text) || bareWord(word.text).length >= 3;
}
