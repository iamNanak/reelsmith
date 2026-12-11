import { captionPaintFor } from '../domain/caption-paint.js';
import type { Rect } from '../domain/geometry.js';
import type { ScheduledEmoji } from './emoji-setup.js';
import type { PassInput, VisualPair } from './frame-pass-types.js';
import { EmojiPass } from './passes/emoji-pass.js';

/** Each pop sits by the caption page on screen when it pops, else by the whole caption band. */
function besidePages(input: PassInput, scheduled: readonly ScheduledEmoji[]): ScheduledEmoji[] {
  const { pages, layouts } = input.captions;
  return scheduled.map((item) => {
    const at = pages.findIndex((p) => p.startMs <= item.pop.atMs && item.pop.atMs < p.endMs);
    const layout = layouts[at];
    if (layout === undefined) return item;
    return { ...item, captionBox: captionPaintFor(layout, undefined, input.look).box };
  });
}

export function emojiPass(input: PassInput, captionBox: Rect | undefined): EmojiPass | undefined {
  const { emojis } = input;
  if (emojis === undefined || emojis.scheduled.length === 0) return undefined;
  return new EmojiPass({
    surface: input.surface,
    painter: input.painter,
    frames: emojis.frames,
    images: emojis.images,
    size: { width: input.surface.width, height: input.surface.height },
    emojis: besidePages(input, emojis.scheduled),
    ...(captionBox === undefined ? {} : { captionBox }),
  });
}

export function missingImagesOf(visuals: VisualPair, emojis: EmojiPass | undefined): string[] {
  const visual =
    visuals === undefined ? [] : [...visuals.behind.missingImages, ...visuals.front.missingImages];
  return [...new Set([...visual, ...(emojis?.missingImages ?? [])])].sort();
}
