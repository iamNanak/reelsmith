import { z } from 'zod';
import { numberSlot, slotText } from '../../domain/slots.js';

export const ProgressRingSlots = z
  .strictObject({
    /** The part, e.g. 68 (of 100) or 3 (of 4). */
    value: numberSlot.refine((v) => v >= 0, { error: 'must not be negative' }),
    /** The whole; 100 by default, so value is a percentage. */
    max: numberSlot.refine((v) => v > 0, { error: 'must be more than 0' }).default(100),
    /** What the share is of, e.g. "of viewers drop off in 3 seconds". */
    label: slotText(48),
  })
  .refine((data) => data.value <= data.max, {
    error: 'value must not be more than max',
    path: ['value'],
  });

export type ProgressRingData = z.output<typeof ProgressRingSlots>;
