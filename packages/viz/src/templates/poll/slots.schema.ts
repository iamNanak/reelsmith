import { z } from 'zod';
import { highlightSlot, numberSlot, slotText } from '../../domain/slots.js';

export const PollSlots = z
  .strictObject({
    question: slotText(60),
    /** 2–4 options; more is unreadable on a phone. */
    options: z
      .array(
        z.strictObject({
          label: slotText(24),
          percent: numberSlot.refine((v) => v >= 0 && v <= 100, {
            error: 'a share must be between 0 and 100',
          }),
          highlight: highlightSlot,
        }),
      )
      .min(2, { error: 'needs at least 2 options' })
      .max(4, { error: 'at most 4 options stay readable on a phone' }),
    /** Total votes, counted up under the bars. */
    votes: z.int().min(0).optional(),
  })
  .refine((data) => data.options.reduce((sum, option) => sum + option.percent, 0) > 0, {
    error: 'at least one option needs a share above 0',
    path: ['options'],
  });

export type PollData = z.output<typeof PollSlots>;
