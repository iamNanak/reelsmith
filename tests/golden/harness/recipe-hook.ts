// The hook card part of a golden recipe (decision 0013): the card's words and look, and the
// spoken words it holds until, written by text so the recipe survives re-transcription.
import { err, IdSchema, ok, type Result, type TranscriptWord } from '@reelsmith/schema';
import { z } from 'zod';
import { findPhrase } from './recipe-words.js';

export const PhraseRefSchema = z.strictObject({
  text: z.string().min(1),
  nth: z.number().int().positive().default(1),
});

/** Becomes `plan.style.slots.hook`; `until` becomes `untilWord` (the phrase's last word). */
export const RecipeHookSchema = z.strictObject({
  text: z.string().min(1),
  preset: IdSchema.optional(),
  palette: IdSchema.optional(),
  position: IdSchema.optional(),
  until: PhraseRefSchema.optional(),
  captions: z.enum(['hide', 'show']).optional(),
});

export type RecipeHook = z.output<typeof RecipeHookSchema>;

/** The plan's `style.slots.hook` object for this transcript. */
export function hookSlot(
  hook: RecipeHook,
  words: readonly TranscriptWord[],
): Result<Record<string, unknown>, string> {
  const { until, ...rest } = hook;
  if (until === undefined) return ok({ ...rest });
  const found = findPhrase(words, until);
  if (!found.ok) return err(found.error);
  return ok({ ...rest, untilWord: found.value.endWord });
}

/** Where the hook's hold ends in source time, or undefined without `until`. */
export function hookUntilMs(
  hook: RecipeHook | undefined,
  words: readonly TranscriptWord[],
): number | undefined {
  if (hook?.until === undefined) return undefined;
  const found = findPhrase(words, hook.until);
  return found.ok ? words[found.value.endWord]?.range.endMs : undefined;
}
