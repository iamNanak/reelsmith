import { z } from 'zod';
import { WordIndexSchema } from './anchor.js';
import { CaptionTranslationSchema } from './caption-translation.js';
import { IdSchema } from './ids.js';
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
 * Small user-requested changes on top of the chosen caption preset. Only shapes and the fixed
 * ranges are checked here; limits that depend on the style or canvas (minimum text size, room
 * above `bottomY`, whether `pop` applies) are checked in render. Never colours or fonts.
 */
export const CaptionTweaksSchema = z.strictObject({
  lines: z
    .union([
      z.literal('word'),
      z.strictObject({
        max: z.union([z.literal(1), z.literal(2)]),
        chars: z.number().int().min(8).max(28),
      }),
    ])
    .optional(),
  sizePx: z.number().int().min(1).max(160).optional(),
  bottomY: z.number().int().min(0).optional(),
  uppercase: z.boolean().optional(),
  pop: z
    .strictObject({
      scale: z.number().min(1.05).max(1.2).optional(),
      ms: z.number().int().min(120).max(300).optional(),
      /** `keep` (the default): growth capped by the word gaps; `full`: the full peak, lines wrap sooner. */
      spacing: z.enum(['keep', 'full']).optional(),
    })
    .optional(),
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
  /** A designer preset of the style, by id. No default: a default would change every planId. */
  preset: IdSchema.optional(),
  tweaks: CaptionTweaksSchema.optional(),
  /** A translated second line under each page. No default (planId). See decision 0012. */
  translation: CaptionTranslationSchema.optional(),
});

export type Captions = z.infer<typeof CaptionsSchema>;
export type CaptionTweaks = z.infer<typeof CaptionTweaksSchema>;
export type CaptionReplace = z.infer<typeof CaptionReplaceSchema>;
