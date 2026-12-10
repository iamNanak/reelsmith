import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { largestFit } from '../../layout/fit-size.js';
import { itemStarts, newestStarted, progressFrom, reportTooDense } from '../../layout/reveal.js';
import { dot } from '../../layout/shapes.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { ShortListSlots, type ShortListData } from './slots.schema.js';

/** Room left of an item at `px` for its bullet. */
function bulletRoom(px: number): number {
  return Math.round(px * 0.7);
}

/** Where items start fitting from: big on a cover, the label size on a plate over the speaker. */
function startPx(ctx: FrameContext): number {
  const cover = ctx.layout === 'full-screen' || ctx.layout === 'split';
  return cover ? Math.round(ctx.bodyPx * 2.5) : ctx.bodyPx;
}

/** Room kept under a full-screen list, so it never sits on the box's bottom edge. */
function bottomGap(ctx: FrameContext): number {
  return ctx.layout === 'full-screen' ? ctx.minTextPx : 0;
}

/** Space between items, growing with them from the label-size gap. */
function itemGap(ctx: FrameContext, blocks: readonly TextBlock[]): number {
  const px = blocks[0]?.sizePx ?? ctx.bodyPx;
  return Math.round((ctx.minTextPx * 0.3 * px) / ctx.bodyPx);
}

/** Each item's text, laid out from y = 0; placed later by its offset. */
function itemBlocks(data: ShortListData, ctx: FrameContext, preferredPx: number): TextBlock[] {
  const room = bulletRoom(preferredPx);
  return data.items.map((text, index) =>
    textBlock(ctx, {
      text,
      path: `data.items[${String(index)}]`,
      ...{ x: ctx.box.x + room, y: 0, maxWidth: ctx.box.width - room },
      preferredPx,
      font: bodyFont(ctx.theme),
      // A cover's tall box takes a third line, so the items can be bigger.
      maxLines: ctx.layout === 'full-screen' ? 3 : 2,
    }),
  );
}

function stackHeight(blocks: readonly TextBlock[], gap: number): number {
  return blocks.reduce((sum, b) => sum + b.height, 0) + gap * (blocks.length - 1);
}

/** Items as large as fit the box under the title, from startPx down. */
function fittedBlocks(data: ShortListData, ctx: FrameContext): TextBlock[] {
  const room = withTitle(ctx, data.title).body.height - bottomGap(ctx);
  return largestFit({
    fromPx: startPx(ctx),
    minPx: ctx.minTextPx,
    build: (px) => ({ px, blocks: itemBlocks(data, ctx, px) }),
    // Every item at the one size: a list in mixed sizes reads as a mistake.
    fits: ({ px, blocks }) =>
      blocks.every((b) => b.sizePx >= px) && stackHeight(blocks, itemGap(ctx, blocks)) <= room,
  }).blocks;
}

interface Row {
  readonly block: TextBlock;
  readonly top: number;
  readonly body: Box;
  readonly accent: boolean;
}

function rowItems({ block, top, body, accent }: Row): DisplayItem[] {
  const px = block.sizePx;
  const bullet = dot({
    cx: body.x + Math.round(px * 0.2),
    cy: top + px * 0.55,
    r: Math.round(px * 0.16),
    fill: accent ? 'accent' : 'neutral',
  });
  return [bullet, ...block.items.map((item) => ({ ...item, y: item.y + top }))];
}

function frame(data: ShortListData, ctx: FrameContext): DisplayItem[] {
  const blocks = fittedBlocks(data, ctx);
  const gap = itemGap(ctx, blocks);
  const height = stackHeight(blocks, gap);
  const titled = withTitle(ctx, data.title, height);
  if (height > titled.body.height)
    reportTooDense(ctx, 'data.items', `${String(blocks.length)} items`);
  const starts = itemStarts(ctx, data.items);
  const newest = newestStarted(ctx, starts);
  let top = titled.body.y;
  const rows = blocks.flatMap((block, index) => {
    const shown = progressFrom(ctx, starts[index] ?? 0);
    const items = rowItems({ block, top, body: titled.body, accent: index === newest });
    top += block.height + gap;
    return shown <= 0 ? [] : items.map((item) => fadeItem(item, shown));
  });
  return [...titled.items, ...rows];
}

export const shortListTemplate = defineTemplate({
  id: 'short-list',
  summary:
    'A short bullet list that builds in item by item as the speaker says each one (start each item with the word spoken); the newest is highlighted. Fits a lower plate; big and centred as a full-screen cover. Data: title?, items[2–4] (≤ 28 chars each, the spoken words)',
  layouts: ['lower-plate', 'behind-speaker', 'split', 'full-screen'],
  slots: ShortListSlots,
  example: { title: 'What works', items: ['Hook fast', 'Cut pauses', 'Ask a question'] },
  frame,
});
