import { z } from 'zod';
import { slotText } from '../../domain/slots.js';

export const SearchBarSlots = z.strictObject({
  /** What is typed into the bar. */
  query: slotText(60),
  /** Lines that drop in under the bar once the query is typed; the first lights up. */
  suggestions: z.array(slotText(60)).max(3, { error: 'at most 3 suggestions' }).optional(),
});

export type SearchBarData = z.output<typeof SearchBarSlots>;
