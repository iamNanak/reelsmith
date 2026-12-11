import { z } from 'zod';
import { imagePathSlot, slotText } from '../../domain/slots.js';

/** How the picture moves while it is on screen (a slow Ken Burns move). */
const PHOTO_MOVES = ['push-in', 'pull-out', 'pan-left', 'pan-right'] as const;

export const PhotoSlots = z.strictObject({
  /** Absolute path of a JPEG, PNG or WebP on this computer (find_broll gives it). */
  image: imagePathSlot(
    'image must be a .jpg, .jpeg, .png or .webp file path (find_broll gives one)',
  ),
  /** A short label on the picture, e.g. "Sanxingdui, 1986". Most B-roll needs none. */
  caption: slotText(28).optional(),
  /** Default push-in. */
  move: z.enum(PHOTO_MOVES).optional(),
  /**
   * `fill` (default) fills the frame; `wide` keeps a landscape picture landscape: a 4:3 crop the
   * frame's full width, a little above centre, on plain white, held still (no zoom past 1x).
   */
  frame: z.enum(['fill', 'wide']).optional(),
});

export type PhotoData = z.output<typeof PhotoSlots>;
export type PhotoMove = (typeof PHOTO_MOVES)[number];
