import { z } from 'zod';
import { slotText, titleSlot } from '../../domain/slots.js';
import { actionsSlot } from '../../domain/steps-slot.js';

export const StepsListSlots = z.strictObject({
  title: titleSlot,
  /** 2–6 short steps, in order. They tick in one by one across the spoken span. */
  steps: z
    .array(slotText(40))
    .min(2, { error: 'needs at least 2 steps' })
    .max(6, { error: 'at most 6 steps stay readable' }),
  /** Word-driven actions; targets are 1-based positions as text ("1", "2", ...). */
  actions: actionsSlot,
});

export type StepsListData = z.output<typeof StepsListSlots>;
