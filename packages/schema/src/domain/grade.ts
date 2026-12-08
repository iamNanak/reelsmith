import { z } from 'zod';
import { WordAnchorSchema } from './anchor.js';

/**
 * A different look over a span of words. Outside every range the base look shows. The range
 * fades in over GRADE_FADE_MS before its first word, so the look is full when that word starts,
 * and fades out over GRADE_FADE_MS after its last word.
 */
export const GradeRangeSchema = z.strictObject({
  anchor: WordAnchorSchema,
  lutId: z.string().min(1),
  strength: z.number().min(0).max(1).default(1),
});

/**
 * A colour look: an owned .cube LUT by id, blended with the source by `strength`. `ranges`
 * change the look over spans of words. For ranges with no base look, give a base of
 * `{ lutId: 'neutral', strength: 0 }`.
 */
export const GradeSchema = z.strictObject({
  lutId: z.string().min(1),
  strength: z.number().min(0).max(1).default(1),
  ranges: z.array(GradeRangeSchema).optional(),
});

export type GradeRange = z.infer<typeof GradeRangeSchema>;
export type Grade = z.infer<typeof GradeSchema>;

/** How long a grade range takes to fade in before its first word, and out after its last. */
export const GRADE_FADE_MS = 500;
