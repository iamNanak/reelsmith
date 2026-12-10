import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { largestFit } from '../../layout/fit-size.js';
import { newestRevealed, reportTooDense, revealProgress } from '../../layout/reveal.js';
import { dot } from '../../layout/shapes.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { ShortListSlots, type ShortListData } from './slots.schema.js';

/** Room left of each item for its bullet. */
function bulletRoom(ctx: FrameContext): number {
  return Math.round(ctx.bodyPx * 0.7);
}

function itemGap(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * 0.3);
}

/** Each item's text, laid out from y = 0; placed later by its offset. */
function itemBlocks(data: ShortListData, ctx: FrameContext, preferredPx: number): TextBlock[] {
  const room = bulletRoom(ctx);
  return data.items.map((text, index) =>
    textBlock(ctx, {
      text,
      path: `data.items[${String(index)}]`,
      ...{ x: ctx.box.x + room, y: 0, maxWidth: ctx.box.width - room },
      preferredPx,
      font: bodyFont(ctx.theme),
      maxLines: 2,
    }),
  );
}

function stackHeight(blocks: readonly TextBlock[], gap: number): number {
  return blocks.reduce((sum, b) => sum + b.height, 0) + gap * (blocks.length - 1);
}

/** Items at the label size, or as large as fits the box below it (wide plates). */
function fittedBlocks(data: ShortListData, ctx: FrameContext): TextBlock[] {
  const room = withTitle(ctx, data.title).body.height;
  return largestFit({
    fromPx: ctx.bodyPx,
    minPx: ctx.minTextPx,
    build: (px) => itemBlocks(data, ctx, px),
    fits: (blocks) => stackHeight(blocks, itemGap(ctx)) <= room,
  });
}

interface Row {
  readonly ctx: FrameContext;
  readonly block: TextBlock;
  readonly top: number;
  readonly body: Box;
  readonly accent: boolean;
}

function rowItems({ ctx, block, top, body, accent }: Row): DisplayItem[] {
  const bullet = dot({
    cx: body.x + Math.round(ctx.bodyPx * 0.2),
    cy: top + block.sizePx * 0.55,
    r: Math.round(ctx.bodyPx * 0.16),
    fill: accent ? 'accent' : 'neutral',
  });
  return [bullet, ...block.items.map((item) => ({ ...item, y: item.y + top }))];
}

function frame(data: ShortListData, ctx: FrameContext): DisplayItem[] {
  const blocks = fittedBlocks(data, ctx);
  const gap = itemGap(ctx);
  const height = stackHeight(blocks, gap);
  const titled = withTitle(ctx, data.title, height);
  if (height > titled.body.height)
    reportTooDense(ctx, 'data.items', `${String(blocks.length)} items`);
  const newest = newestRevealed(ctx, blocks.length);
  let top = titled.body.y;
  const rows = blocks.flatMap((block, index) => {
    const shown = revealProgress(ctx, index, blocks.length);
    const items = rowItems({ ctx, block, top, body: titled.body, accent: index === newest });
    top += block.height + gap;
    return shown <= 0 ? [] : items.map((item) => fadeItem(item, shown));
  });
  return [...titled.items, ...rows];
}

export const shortListTemplate = defineTemplate({
  id: 'short-list',
  summary:
    'A short bullet list that builds in item by item as the speaker names them; the newest is highlighted. Fits a lower plate. Data: title?, items[2–4] (≤ 28 chars each, the spoken words)',
  layouts: ['lower-plate', 'behind-speaker', 'split', 'full-screen'],
  slots: ShortListSlots,
  example: { title: 'What works', items: ['Hook fast', 'Cut pauses', 'Ask a question'] },
  frame,
});
