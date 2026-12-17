import { z } from 'zod';
import { highlightSlot, numberSlot, slotText, titleSlot, unitSlot } from '../../domain/slots.js';

export const BarRaceSlots = z
  .strictObject({
    title: titleSlot,
    unit: unitSlot,
    /** The bars, in a fixed order; frames give one value per item in the same order. */
    items: z
      .array(z.strictObject({ label: slotText(20), highlight: highlightSlot }))
      .min(2, { error: 'needs at least 2 items to race' })
      .max(8, { error: 'at most 8 bars stay readable while they move' }),
    /** 2–10 moments in time (years, months); the bars move from one frame to the next. */
    frames: z
      .array(
        z.strictObject({
          label: slotText(12),
          values: z.array(numberSlot.refine((v) => v >= 0, { error: 'must not be negative' })),
        }),
      )
      .min(2, { error: 'a race needs 2–10 frames; for one set of values use comparison-bars' })
      .max(10, { error: 'a race needs 2–10 frames; use fewer, or split it into two visuals' }),
  })
  .superRefine((data, ctx) => {
    data.frames.forEach((frame, k) => {
      if (frame.values.length === data.items.length) return;
      ctx.addIssue({
        code: 'custom',
        message: 'give one value per item, in the order of items',
        path: ['frames', k, 'values'],
      });
    });
  });

export type BarRaceData = z.output<typeof BarRaceSlots>;
