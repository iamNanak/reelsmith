import { z } from 'zod';
import { slotText } from '../../domain/slots.js';

export const KeyWordSlots = z.strictObject({
  /** The word or short phrase the speaker says, exactly as spoken, e.g. "Retention". */
  word: slotText(24),
  /** An optional short line under it, from the speaker's own words. */
  sub: slotText(48).optional(),
});

export type KeyWordData = z.output<typeof KeyWordSlots>;
