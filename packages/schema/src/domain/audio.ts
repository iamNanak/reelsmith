import { z } from 'zod';
import { IdSchema } from './ids.js';
import { MillisecondsSchema } from './time.js';

/** Background music, ducked under speech. Target from the brief: 10–14 dB. */
export const MusicSchema = z.strictObject({
  id: IdSchema,
  trackId: z.string().min(1),
  duckDb: z.number().min(10).max(14).default(12),
  gainDb: z.number().min(-30).max(0).default(-6),
  /** What to do when the track is shorter than the reel. Longer tracks are trimmed. */
  fit: z.enum(['loop', 'trim']).default('loop'),
  fadeOutMs: z.number().int().min(0).max(5000).default(1500),
});

/** A sound effect that starts at a SOURCE time; it is dropped if that moment is cut. */
export const SfxSchema = z.strictObject({
  id: IdSchema,
  trackId: z.string().min(1),
  atMs: MillisecondsSchema,
  gainDb: z.number().min(-30).max(0).default(-6),
});

export const AudioPlanSchema = z.strictObject({
  music: MusicSchema.optional(),
  sfx: z.array(SfxSchema).optional(),
});

export type Sfx = z.infer<typeof SfxSchema>;
export type AudioPlan = z.infer<typeof AudioPlanSchema>;
