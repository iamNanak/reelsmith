import { z } from 'zod';
import { TimeRangeSchema } from './time.js';

/** Why a stretch of source footage was removed. */
export const CutReasonSchema = z.enum(['dead-air', 'filler', 'retake', 'manual']);

/** A removed range of the source clip. Everything not cut is kept, in order. */
export const CutSchema = z.object({
  range: TimeRangeSchema,
  reason: CutReasonSchema,
});

export type Cut = z.infer<typeof CutSchema>;
