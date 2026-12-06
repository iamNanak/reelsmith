import { z } from 'zod';
import { MillisecondsSchema } from './time.js';

/** Background music, ducked under speech. Target from the brief: 10–14 dB. */
export const MusicSchema = z.object({
  trackId: z.string().min(1),
  duckDb: z.number().min(10).max(14).default(12),
});

export const SoundEffectSchema = z.object({
  effectId: z.string().min(1),
  atMs: MillisecondsSchema,
});

export const AudioPlanSchema = z.object({
  music: MusicSchema.optional(),
  effects: z.array(SoundEffectSchema).default([]),
});

export type AudioPlan = z.infer<typeof AudioPlanSchema>;
