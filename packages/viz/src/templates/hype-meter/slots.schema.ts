import { z } from 'zod';
import { numberSlot, slotText } from '../../domain/slots.js';

export const HypeMeterSlots = z.strictObject({
  /** What is being measured, e.g. "Hype". */
  label: slotText(24),
  /** The level the meter fills to, as a share of the meter. */
  value: numberSlot.refine((v) => v >= 0 && v <= 100, {
    error: 'value is a share of the meter, 0–100',
  }),
});

export type HypeMeterData = z.output<typeof HypeMeterSlots>;
