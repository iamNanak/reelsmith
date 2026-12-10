import { z } from 'zod';
import { slotText } from '../../domain/slots.js';

const VIDEO_FILE = /\.(?:mp4|mov|m4v)$/iu;

export const VideoSlots = z.strictObject({
  /** Absolute path of an MP4 or MOV clip on this computer (find_broll gives it). */
  video: z
    .string()
    .trim()
    .min(1)
    .max(1024)
    .refine((path) => VIDEO_FILE.test(path), {
      error: 'video must be a .mp4, .mov or .m4v file path (find_broll gives one)',
    }),
  /** Where in the clip to start, in ms (get_broll picks the liveliest part). Default 0. */
  startMs: z.int().min(0).max(3_600_000).optional(),
  /** A short label on the clip, e.g. "Mumbai, 2024". Most B-roll needs none. */
  caption: slotText(28).optional(),
});

export type VideoData = z.output<typeof VideoSlots>;
