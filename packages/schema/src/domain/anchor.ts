import { z } from 'zod';

/** Index of a word in the analysis transcript (Analysis.transcript.words[i]). */
export const WordIndexSchema = z.number().int().nonnegative();

/** A span of transcript words, inclusive. Timing comes from the transcript, never from the agent. */
export const WordAnchorSchema = z
  .strictObject({
    startWord: WordIndexSchema,
    endWord: WordIndexSchema,
  })
  .refine((anchor) => anchor.endWord >= anchor.startWord, {
    error: 'endWord must not be before startWord',
  });

export type WordAnchor = z.infer<typeof WordAnchorSchema>;
