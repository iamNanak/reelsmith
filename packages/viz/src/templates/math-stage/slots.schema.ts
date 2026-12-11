import { z } from 'zod';
import { slotText } from '../../domain/slots.js';

export const MathStageSlots = z.strictObject({
  /**
   * 2–4 lines of a sum, in order; the last is the result ("= 200 images a second"). Each line
   * appears as its first word is spoken, so start a line with a word the speaker says.
   */
  lines: z
    .array(slotText(40))
    .min(2, { error: 'a sum needs at least 2 lines: what you start from and the result' })
    .max(4, { error: 'at most 4 lines stay readable' }),
});

export type MathStageData = z.output<typeof MathStageSlots>;
