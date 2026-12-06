// Finds recipe words in a transcript by text, so recipes survive re-transcription.
import { err, ok, type Result, type TranscriptWord, type WordAnchor } from '@reelsmith/schema';
import { normaliseWord } from './normalise-text.js';

export interface PhraseRef {
  /** One word or a few words in a row, e.g. "orders" or "first hundred orders". */
  readonly text: string;
  /** 1 for the first time the phrase is said, 2 for the second, ... */
  readonly nth: number;
}

function startsAt(spoken: readonly string[], tokens: readonly string[], start: number): boolean {
  return tokens.every((token, offset) => spoken[start + offset] === token);
}

function notFound(ref: PhraseRef): string {
  return `recipe word "${ref.text}" (nth ${String(ref.nth)}) not in transcript, update the recipe`;
}

/** The word span of the nth occurrence; case, punctuation and Unicode form are ignored. */
export function findPhrase(
  words: readonly TranscriptWord[],
  ref: PhraseRef,
): Result<WordAnchor, string> {
  const tokens = ref.text
    .split(/\s+/)
    .map(normaliseWord)
    .filter((token) => token !== '');
  if (tokens.length === 0) return err(notFound(ref));
  const spoken = words.map((word) => normaliseWord(word.text));
  let seen = 0;
  for (let start = 0; start + tokens.length <= spoken.length; start += 1) {
    if (!startsAt(spoken, tokens, start)) continue;
    seen += 1;
    if (seen === ref.nth) return ok({ startWord: start, endWord: start + tokens.length - 1 });
  }
  return err(notFound(ref));
}
