import { z } from 'zod';
import { MillisecondsSchema } from './time.js';

export const FACE_TRACK_VERSION = 1;

/** A face box as fractions of the source frame (0–1), after rotation is applied. */
export const FaceBoxSchema = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});

/**
 * The main face per sampled frame, written by packages/analyze as face-track.json next to
 * person-mask.mkv and read by the render camera pass. A sample without `box` saw no face.
 */
export const FaceTrackSchema = z.strictObject({
  version: z.literal(FACE_TRACK_VERSION),
  samples: z.array(
    z.strictObject({
      atMs: MillisecondsSchema,
      box: FaceBoxSchema.optional(),
    }),
  ),
});

export type FaceBox = z.infer<typeof FaceBoxSchema>;
export type FaceTrack = z.infer<typeof FaceTrackSchema>;
