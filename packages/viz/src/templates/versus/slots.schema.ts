import { z } from 'zod';
import { pictureSlot } from '../../domain/picture.js';
import { slotText, titleSlot } from '../../domain/slots.js';
import { actionsSlot } from '../../domain/steps-slot.js';

const VersusSide = z.strictObject({
  /** The side's name as spoken, e.g. "Agency". */
  label: slotText(24),
  /** Up to 3 short points about this side, from the speaker's words. */
  points: z
    .array(slotText(32))
    .max(3, { error: 'at most 3 points per side stay readable' })
    .optional(),
  /** The side's number in a box under its name, e.g. "₹18 L". Can wait as "?" for a `reveal`. */
  value: slotText(12).optional(),
  /** A picture above the name: an image file path, `icon:<name>` or `emoji:<emoji>`. */
  image: pictureSlot.optional(),
});

export const VersusSlots = z.strictObject({
  title: titleSlot,
  /** Shown first: top on tall frames, left on wide ones. */
  left: VersusSide,
  /** Shown second: bottom on tall frames, right on wide ones. */
  right: VersusSide,
  /** The side the point is about, its name in the accent colour. Default "right". */
  highlight: z.enum(['left', 'right'], { error: 'highlight must be "left" or "right"' }).optional(),
  /** Beats on spoken words; targets are "left" and "right". */
  actions: actionsSlot,
});

export type VersusData = z.output<typeof VersusSlots>;
export type VersusSideData = z.output<typeof VersusSide>;
