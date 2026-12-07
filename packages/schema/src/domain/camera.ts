import { z } from 'zod';
import { IdSchema } from './ids.js';
import { TimeRangeSchema } from './time.js';

/** Where a move points: the tracked face, or a fixed point as fractions of the source frame. */
export const CameraTargetSchema = z.union([
  z.literal('face'),
  z.strictObject({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  }),
]);

/**
 * One camera move over a stretch of SOURCE time. `punch-in` jumps to `scale` at the start;
 * `zoom` eases to it across the range. Both return to 1 at the end of the range.
 */
export const CameraMoveSchema = z.strictObject({
  id: IdSchema,
  range: TimeRangeSchema,
  kind: z.enum(['punch-in', 'zoom']).default('punch-in'),
  target: CameraTargetSchema.default('face'),
  scale: z.number().min(1).max(2).default(1.15),
});

/** Camera moves, sorted by start and never overlapping (checked in plan-shape rules). */
export const CameraSchema = z.strictObject({
  moves: z.array(CameraMoveSchema).default([]),
});

export type CameraMove = z.infer<typeof CameraMoveSchema>;
export type Camera = z.infer<typeof CameraSchema>;
