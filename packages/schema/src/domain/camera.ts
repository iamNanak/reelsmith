import { z } from 'zod';
import { TimeRangeSchema } from './time.js';

export const CameraMoveKindSchema = z.enum(['zoom', 'punch-in']);

/** A keyframed camera move. When followFace is true it is centred on the tracked face. */
export const CameraMoveSchema = z.object({
  kind: CameraMoveKindSchema,
  range: TimeRangeSchema,
  scale: z.number().min(1).max(3),
  followFace: z.boolean().default(true),
});

export type CameraMove = z.infer<typeof CameraMoveSchema>;
