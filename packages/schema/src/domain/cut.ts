import { z } from 'zod';
import { IdSchema } from './ids.js';
import { TimeRangeSchema } from './time.js';

/** Why a stretch of source footage was removed. */
export const CutReasonSchema = z.enum(['dead-air', 'filler', 'retake', 'manual']);

/**
 * A removed range of the source clip, exactly as written (padding is already applied
 * by whoever proposed it). Everything not cut is kept, in order.
 */
export const CutSchema = z.strictObject({
  id: IdSchema,
  range: TimeRangeSchema,
  reason: CutReasonSchema,
});

export type Cut = z.infer<typeof CutSchema>;
