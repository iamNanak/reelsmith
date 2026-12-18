import { z } from 'zod';
import { pictureSlot } from '../../domain/picture.js';
import { actionsSlot } from '../../domain/steps-slot.js';
import { highlightSlot, numberSlot, slotText, titleSlot, unitSlot } from '../../domain/slots.js';

export const ComparisonBarsSlots = z.strictObject({
  title: titleSlot,
  unit: unitSlot,
  /** 2–5 items; more is unreadable on a phone. */
  items: z
    .array(
      z.strictObject({
        label: slotText(24),
        value: numberSlot.refine((v) => v >= 0, { error: 'must not be negative' }),
        highlight: highlightSlot,
        /** A picture left of the label: an image file, `icon:<name>` or `emoji:<emoji>`. */
        image: pictureSlot.optional(),
      }),
    )
    .min(2, { error: 'needs at least 2 items to compare' })
    .max(5, { error: 'at most 5 bars stay readable on a phone' }),
  /** Word-driven build-up; targets are the item labels. */
  actions: actionsSlot,
});

export type ComparisonBarsData = z.output<typeof ComparisonBarsSlots>;
