import { z } from 'zod';
import { slotText, titleSlot } from '../../domain/slots.js';

export const CountdownSlots = z.strictObject({
  /** Seconds to count down from, e.g. 5. */
  from: z
    .int()
    .min(1, { error: 'count from at least 1 second' })
    .max(60, { error: 'count at most 60 seconds; a reel moment is short' }),
  /** What the countdown is for, e.g. "Launch in". */
  label: titleSlot,
  /** The word shown when the count reaches 0. */
  end: slotText(12).default('GO'),
});

export type CountdownData = z.output<typeof CountdownSlots>;
