import { z } from 'zod';
import { TimeRangeSchema } from './time.js';

/** One spoken word with its timing in the source clip. */
export const CaptionWordSchema = z.object({
  text: z.string().min(1),
  range: TimeRangeSchema,
  emphasis: z.boolean().default(false),
});

/** Word-by-word captions. The look comes from the preset, never from the agent. */
export const CaptionTrackSchema = z.object({
  presetId: z.string().min(1),
  words: z.array(CaptionWordSchema),
});

export type CaptionWord = z.infer<typeof CaptionWordSchema>;
export type CaptionTrack = z.infer<typeof CaptionTrackSchema>;
