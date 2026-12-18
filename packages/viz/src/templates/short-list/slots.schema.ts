import { z } from 'zod';
import { pictureSlot, type Picture } from '../../domain/picture.js';
import { slotText, titleSlot } from '../../domain/slots.js';
import { actionsSlot } from '../../domain/steps-slot.js';

const ListItemSlot = z.strictObject({
  text: slotText(28),
  /** A picture left of the text: an image file, `icon:<name>` or `emoji:<emoji>`. */
  image: pictureSlot.optional(),
});

export const ShortListSlots = z.strictObject({
  title: titleSlot,
  /** 2–4 short points, in the order spoken. They build in one by one; the newest is highlighted. */
  items: z
    .array(z.union([slotText(28), ListItemSlot]))
    .min(2, { error: 'needs at least 2 items (use key-word for one)' })
    .max(4, { error: 'at most 4 items fit beside the speaker' }),
  /** Word-driven actions; targets are 1-based positions as text ("1", "2", ...). */
  actions: actionsSlot,
});

export type ShortListData = z.output<typeof ShortListSlots>;

/** One item as the layout reads it: its text and optional picture. */
export interface ListItem {
  readonly text: string;
  readonly image?: Picture | undefined;
}

/** Plain-string and object items normalised once to `{ text, image? }`. */
export function listItems(items: ShortListData['items']): ListItem[] {
  return items.map((item) => (typeof item === 'string' ? { text: item } : item));
}
