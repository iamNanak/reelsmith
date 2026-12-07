import { z } from 'zod';
import { highlightSlot, slotText, titleSlot } from '../../domain/slots.js';

export const TimelineSlots = z.strictObject({
  title: titleSlot,
  /** 2–6 milestones in time order. */
  items: z
    .array(
      z.strictObject({
        /** As spoken: "2019", "Mar 2021", "Day 1". */
        date: slotText(12),
        label: slotText(28),
        highlight: highlightSlot,
      }),
    )
    .min(2, { error: 'needs at least 2 milestones' })
    .max(6, { error: 'at most 6 milestones stay readable' }),
});

export type TimelineData = z.output<typeof TimelineSlots>;
