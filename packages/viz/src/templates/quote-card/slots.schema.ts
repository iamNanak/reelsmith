import { z } from 'zod';
import { slotText } from '../../domain/slots.js';

const MAX_QUOTE = 160;

export const QuoteCardSlots = z.strictObject({
  /** The line the speaker reads, lit word by word. */
  quote: z
    .string()
    .trim()
    .min(1, { error: 'must not be blank' })
    .max(MAX_QUOTE, {
      error: 'a quote card holds at most 160 characters; cut it to the line the speaker reads',
    })
    .transform((text) => text.normalize('NFC')),
  /** Who said it, e.g. "A founder". */
  author: slotText(40).optional(),
});

export type QuoteCardData = z.output<typeof QuoteCardSlots>;
