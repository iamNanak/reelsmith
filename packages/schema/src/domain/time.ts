import { z } from 'zod';

/** Milliseconds from the start of the source clip. Integers avoid float drift. */
export const MillisecondsSchema = z.number().int().nonnegative();

/**
 * A stretch of the SOURCE clip. Every time the agent writes is source time;
 * output time is always derived by buildTimeline, never authored.
 */
export const TimeRangeSchema = z
  .strictObject({
    startMs: MillisecondsSchema,
    endMs: MillisecondsSchema,
  })
  .refine((range) => range.endMs > range.startMs, {
    error: 'endMs must be greater than startMs',
  });

export type TimeRange = z.infer<typeof TimeRangeSchema>;
