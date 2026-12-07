import type { DisplayItem } from '../domain/display-list.js';
import type { Box } from '../domain/safe-area.js';
import type { FrameContext } from '../domain/template.js';
import { displayFont } from '../domain/theme.js';
import { textBlock } from './text-items.js';

export interface TitledArea {
  readonly items: DisplayItem[];
  /** Where the content goes, under the title. */
  readonly body: Box;
}

/**
 * An optional title (up to 2 lines) over the content. Given the content's height, the title and
 * content are centred together in full-screen and lower-plate layouts; behind the speaker they
 * stay at the top, clear of the head and shoulders. Without it the body takes the rest of the box.
 */
export function withTitle(
  ctx: FrameContext,
  title: string | undefined,
  contentHeight?: number,
): TitledArea {
  const { box } = ctx;
  const block =
    title === undefined
      ? undefined
      : textBlock(ctx, {
          text: title,
          path: 'data.title',
          x: box.x,
          y: box.y,
          maxWidth: box.width,
          preferredPx: ctx.bodyPx * 1.25,
          font: displayFont(ctx.theme),
          maxLines: 2,
        });
  const used = block === undefined ? 0 : block.height + Math.round(ctx.minTextPx * 0.5);
  const rest = Math.max(0, box.height - used);
  const height = Math.min(rest, contentHeight ?? rest);
  const offset = ctx.layout === 'behind-speaker' ? 0 : Math.round((rest - height) / 2);
  return {
    items: (block?.items ?? []).map((item) => ({ ...item, y: item.y + offset })),
    body: { x: box.x, y: box.y + used + offset, width: box.width, height },
  };
}
