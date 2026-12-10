import { z } from 'zod';
import { slotText } from '../../domain/slots.js';

/** Picture files render can decode. */
export const PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;

const IMAGE_FILE = /\.(?:jpe?g|png|webp)$/iu;

/** How the picture moves while it is on screen (a slow Ken Burns move). */
export const PHOTO_MOVES = ['push-in', 'pull-out', 'pan-left', 'pan-right'] as const;

export const PhotoSlots = z.strictObject({
  /** Absolute path of a JPEG, PNG or WebP on this computer (find_broll gives it). */
  image: z
    .string()
    .trim()
    .min(1)
    .max(1024)
    .refine((path) => IMAGE_FILE.test(path), {
      error: 'image must be a .jpg, .jpeg, .png or .webp file path (find_broll gives one)',
    }),
  /** A short label on the picture, e.g. "Sanxingdui, 1986". Most B-roll needs none. */
  caption: slotText(28).optional(),
  /** Default push-in. */
  move: z.enum(PHOTO_MOVES).optional(),
});

export type PhotoData = z.output<typeof PhotoSlots>;
export type PhotoMove = (typeof PHOTO_MOVES)[number];
