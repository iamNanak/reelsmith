import type { CaptionLayout } from '../domain/caption-layout.js';
import { captionLineBox } from '../domain/caption-line-box.js';
import type { CaptionPage } from '../domain/caption-pages.js';
import { captionPaintFor } from '../domain/caption-paint.js';
import type { Rect } from '../domain/geometry.js';
import type { ScheduledEmoji } from './emoji-setup.js';
import type { PassInput, VisualPair } from './frame-pass-types.js';
import { EmojiPass } from './passes/emoji-pass.js';

/**
 * Placement "caption": the pop gets the box of its word's caption line, as drawn when it pops
 * (pills and plates included), and leaves with that page. Unchanged when the page lacks the word.
 */
function besideLine(
  input: PassInput,
  item: ScheduledEmoji,
  shown: { page: CaptionPage; layout: CaptionLayout },
): ScheduledEmoji {
  const { pop } = item;
  const unit = shown.page.lines.flat().find((u) => u.words.includes(pop.word));
  const moment = { unit, popScale: 1, atMs: pop.atMs, rate: input.rate };
  const beside = captionLineBox(shown.layout, input.look, { moment, word: pop.word });
  if (beside === undefined) return item;
  const exitByMs = Math.min(item.exitByMs ?? Number.POSITIVE_INFINITY, shown.page.endMs);
  return { ...item, beside, exitByMs };
}

/** Each pop sits by the caption page on screen when it pops, else by the whole caption band. */
function besidePages(input: PassInput, scheduled: readonly ScheduledEmoji[]): ScheduledEmoji[] {
  const { pages, layouts } = input.captions;
  const byLine = input.emojis?.placement === 'caption';
  return scheduled.map((item) => {
    const at = pages.findIndex((p) => p.startMs <= item.pop.atMs && item.pop.atMs < p.endMs);
    const layout = layouts[at];
    const page = pages[at];
    if (layout === undefined || page === undefined) return item;
    const placed = { ...item, captionBox: captionPaintFor(layout, undefined, input.look).box };
    return byLine ? besideLine(input, placed, { page, layout }) : placed;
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
