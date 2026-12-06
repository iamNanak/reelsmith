import { z } from 'zod';

/** Milliseconds from the start of the source clip. Integers avoid float drift. */
export const MillisecondsSchema = z.number().int().nonnegative();

export const TimeRangeSchema = z
  .object({
    startMs: MillisecondsSchema,
    endMs: MillisecondsSchema,
  })
  .refine((range) => range.endMs > range.startMs, {
    error: 'endMs must be greater than startMs',
  });

export type TimeRange = z.infer<typeof TimeRangeSchema>;
