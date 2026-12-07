import { z } from 'zod';
import { numberSlot, slotText, unitSlot } from '../../domain/slots.js';

export const StatCounterSlots = z.strictObject({
  /** The number the counter lands on, exactly as spoken. */
  value: numberSlot,
  /** Where the count starts; 0 by default. */
  from: numberSlot.optional(),
  unit: unitSlot,
  /** What the number counts, e.g. "monthly users". */
  label: slotText(40),
});

export type StatCounterData = z.output<typeof StatCounterSlots>;
