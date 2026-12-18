import { z } from 'zod';
import type { DisplayColor, DisplayItem } from './display-list.js';
import { glyphItems, glyphSlot, type Glyph } from './glyph.js';
import type { Box } from './safe-area.js';
import { IMAGE_FILE } from './slots.js';

/** A picture a visual item can show: an image file on this computer, an icon or an emoji. */
export type Picture = { kind: 'file'; path: string } | Glyph;

const BAD_PICTURE =
  'picture must be a .png, .jpg or .webp file path, "icon:<name>" (find_icon) or "emoji:<emoji>"';

/** A file path, `icon:<name>` or `emoji:<emoji>`, parsed to a Picture. Add `.optional()` at use. */
export const pictureSlot = z
  .string()
  .trim()
  .min(1)
  .max(1024)
  .transform((value, ctx): Picture => {
    if (value.startsWith('icon:') || value.startsWith('emoji:')) {
      const glyph = glyphSlot.safeParse(value);
      if (glyph.success) return glyph.data;
      for (const issue of glyph.error.issues)
        ctx.addIssue({ code: 'custom', message: issue.message });
      return z.NEVER;
    }
    if (!IMAGE_FILE.test(value)) {
      ctx.addIssue({ code: 'custom', message: BAD_PICTURE });
      return z.NEVER;
    }
    return { kind: 'file', path: value };
  });

/** Display items for a picture: a file drawn whole inside the box, or a glyph. */
export function pictureItems(
  picture: Picture,
  place: { box: Box; color: DisplayColor; opacity?: number },
): DisplayItem[] {
  if (picture.kind !== 'file') return glyphItems(picture, place);
  const { box, opacity } = place;
  return [
    {
      kind: 'image',
      ref: picture.path,
      ...box,
      fit: 'contain',
      ...(opacity === undefined ? {} : { opacity }),
    },
  ];
}
