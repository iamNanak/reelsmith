import { z } from 'zod';
import { WordIndexSchema } from './anchor.js';
import { visibleTextSchema } from './text.js';

/** Replace one transcript word's caption text (spelling fixes, Hinglish). Timing is unchanged. */
export const CaptionOverrideSchema = z.strictObject({
  word: WordIndexSchema,
  text: visibleTextSchema(40),
});

const MAX_REPLACE_WORDS = 6;

/** The transcript words a dictionary rule looks for: 1–6 words, matched case-insensitively. */
const ReplaceFromSchema = z
  .string()
  .trim()
  .min(1, { error: 'must not be blank' })
  .max(60, { error: 'must be at most 60 characters' })
  .refine((from) => from.split(/\s+/u).length <= MAX_REPLACE_WORDS, {
    error: `must be at most ${String(MAX_REPLACE_WORDS)} words`,
  });

/**
 * A caption dictionary rule: wherever the kept words spell `from` (ignoring case and edge
 * punctuation), show `to` instead ("Wicked Club" → "Wiki Club", "3D -printed" → "3D-printed").
 * Applies to captions and to featured spoken text; a per-word override on any of the words wins.
 */
export const CaptionReplaceSchema = z.strictObject({
  from: ReplaceFromSchema,
  to: visibleTextSchema(40),
});

/**
 * Word-by-word captions. Words and timings come from the transcript by reference;
 * the look comes from the style. The agent only picks emphasis and fixes text.
 */
export const CaptionsSchema = z.strictObject({
  enabled: z.boolean().default(true),
  emphasis: z.array(WordIndexSchema).default([]),
  overrides: z.array(CaptionOverrideSchema).default([]),
  replace: z.array(CaptionReplaceSchema).max(50).default([]),
});

export type Captions = z.infer<typeof CaptionsSchema>;
export type CaptionReplace = z.infer<typeof CaptionReplaceSchema>;
