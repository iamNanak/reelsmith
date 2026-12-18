import { z } from 'zod';
import { slotText, titleSlot } from '../../domain/slots.js';
import { actionsSlot } from '../../domain/steps-slot.js';

export const ShortListSlots = z.strictObject({
  title: titleSlot,
  /** 2–4 short points, in the order spoken. They build in one by one; the newest is highlighted. */
  items: z
    .array(slotText(28))
    .min(2, { error: 'needs at least 2 items (use key-word for one)' })
    .max(4, { error: 'at most 4 items fit beside the speaker' }),
  /** Word-driven actions; targets are 1-based positions as text ("1", "2", ...). */
  actions: actionsSlot,
});

export type ShortListData = z.output<typeof ShortListSlots>;
