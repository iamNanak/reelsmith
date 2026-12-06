import { z } from 'zod';
import { WordIndexSchema } from './anchor.js';
import { visibleTextSchema } from './text.js';

/** Replace one transcript word's caption text (spelling fixes, Hinglish). Timing is unchanged. */
export const CaptionOverrideSchema = z.strictObject({
  word: WordIndexSchema,
  text: visibleTextSchema(40),
});

/**
 * Word-by-word captions. Words and timings come from the transcript by reference;
 * the look comes from the style. The agent only picks emphasis and fixes text.
 */
export const CaptionsSchema = z.strictObject({
  enabled: z.boolean().default(true),
  emphasis: z.array(WordIndexSchema).default([]),
  overrides: z.array(CaptionOverrideSchema).default([]),
});

export type Captions = z.infer<typeof CaptionsSchema>;
