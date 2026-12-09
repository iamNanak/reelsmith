import { z } from 'zod';
import { WordIndexSchema } from './anchor.js';
import { visibleTextSchema } from './text.js';

/** "en", "hi", "hi-Latn", "pt-BR": a language code with optional subtags. */
const LANG_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u;

/**
 * One translated phrase, keyed by the transcript words it translates (inclusive). Word ranges,
 * not pages, so the translation survives cuts, style swaps and every canvas.
 */
export const CaptionTranslationSegmentSchema = z
  .strictObject({
    startWord: WordIndexSchema,
    endWord: WordIndexSchema,
    text: visibleTextSchema(120),
  })
  .refine((segment) => segment.endWord >= segment.startWord, {
    error: 'endWord must not be before startWord',
  });

/**
 * A second, translated caption line under each page. The user's agent writes it; the engine only
 * lays it out. No defaults: a default would change every existing planId (decision 0012).
 */
export const CaptionTranslationSchema = z.strictObject({
  lang: z.string().regex(LANG_PATTERN, { error: 'must be a language code such as "en" or "hi"' }),
  segments: z.array(CaptionTranslationSegmentSchema).min(1).max(400),
  /** `false` keeps the translation for subtitle files only: nothing is drawn on the video. */
  show: z.boolean().optional(),
});

export type CaptionTranslationSegment = z.infer<typeof CaptionTranslationSegmentSchema>;
export type CaptionTranslation = z.infer<typeof CaptionTranslationSchema>;
