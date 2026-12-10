import { z } from 'zod';
import { slotText, titleSlot } from '../../domain/slots.js';

export const ShortListSlots = z.strictObject({
  title: titleSlot,
  /** 2–4 short points, in the order spoken. They build in one by one; the newest is highlighted. */
  items: z
    .array(slotText(28))
    .min(2, { error: 'needs at least 2 items (use key-word for one)' })
    .max(4, { error: 'at most 4 items fit beside the speaker' }),
});

export type ShortListData = z.output<typeof ShortListSlots>;
