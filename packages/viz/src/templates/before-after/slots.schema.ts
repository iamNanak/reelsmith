import { z } from 'zod';
import { numberSlot, slotText, titleSlot, unitSlot } from '../../domain/slots.js';

const SideSlots = z
  .strictObject({
    label: slotText(20),
    /** A number for this state, e.g. 40 (hours). */
    value: numberSlot.optional(),
    /** An image for this state: a still or asset reference render can resolve. */
    image: z.string().min(1).optional(),
  })
  .refine((side) => side.value !== undefined || side.image !== undefined, {
    error: 'give a value or an image',
  });

export const BeforeAfterSlots = z.strictObject({
  title: titleSlot,
  unit: unitSlot,
  before: SideSlots,
  after: SideSlots,
});

export type BeforeAfterData = z.output<typeof BeforeAfterSlots>;
export type BeforeAfterSide = BeforeAfterData['before'];
