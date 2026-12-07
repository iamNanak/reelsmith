import { z } from 'zod';
import { IdSchema } from './ids.js';
import { MillisecondsSchema } from './time.js';

export const STYLE_PROFILE_VERSION = 1;

/**
 * What "clone a creator" learns from 3–5 of their reels (packages/clone), saved on its own
 * and pointed at from a plan by style.profileId. It never holds the creator's footage.
 */
export const StyleProfileSchema = z.strictObject({
  version: z.literal(STYLE_PROFILE_VERSION),
  id: IdSchema,
  name: z.string().min(1).max(80),
  reels: z.number().int().min(1).max(10),
  cuts: z.strictObject({
    perMinute: z.number().nonnegative(),
    medianShotMs: MillisecondsSchema,
  }),
  captions: z.strictObject({
    /** Vertical centre of the caption block: 0 is the top of the frame, 1 the bottom. */
    yFraction: z.number().min(0).max(1),
    case: z.enum(['upper', 'lower', 'sentence', 'mixed']),
    wordsPerLine: z.number().int().min(1).max(12).optional(),
    font: z.string().min(1).optional(),
  }),
  music: z.strictObject({
    present: z.boolean(),
    bpm: z.number().min(40).max(220).optional(),
  }),
});

export type StyleProfile = z.infer<typeof StyleProfileSchema>;
