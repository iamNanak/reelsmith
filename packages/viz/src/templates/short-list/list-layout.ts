import type { DisplayColor, DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { largestFit } from '../../layout/fit-size.js';
import { dot } from '../../layout/shapes.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';

/** Room left of an item at `px` for its bullet. */
function bulletRoom(px: number): number {
  return Math.round(px * 0.7);
}

/** Where items start fitting from: big on a cover, the label size on a plate over the speaker. */
function startPx(ctx: FrameContext): number {
  const cover = ['full-screen', 'split', 'face-circle'].includes(ctx.layout);
  return cover ? Math.round(ctx.bodyPx * 2.5) : ctx.bodyPx;
}

/** Room kept under a full-screen list, so it never sits on the box's bottom edge. */
export function bottomGap(ctx: FrameContext): number {
  return ctx.layout === 'full-screen' ? ctx.minTextPx : 0;
}

/** Space between items, growing with them from the label-size gap. */
export function itemGap(ctx: FrameContext, blocks: readonly TextBlock[]): number {
  const px = blocks[0]?.sizePx ?? ctx.bodyPx;
  return Math.round((ctx.minTextPx * 0.3 * px) / ctx.bodyPx);
}

/** One item's text at `preferredPx`, laid out from y = 0; placed later by its offset. */
export function itemBlock(
  ctx: FrameContext,
  { text, index }: { readonly text: string; readonly index: number },
  preferredPx: number,
): TextBlock {
  const room = bulletRoom(preferredPx);
  return textBlock(ctx, {
    text,
    path: `data.items[${String(index)}]`,
    ...{ x: ctx.box.x + room, y: 0, maxWidth: ctx.box.width - room },
    preferredPx,
    font: bodyFont(ctx.theme),
    // A cover's tall box takes a third line, so the items can be bigger.
    maxLines: ctx.layout === 'full-screen' ? 3 : 2,
  });
}

export function stackHeight(blocks: readonly TextBlock[], gap: number): number {
  return blocks.reduce((sum, b) => sum + b.height, 0) + gap * (blocks.length - 1);
}

/** Items as large as fit `room` px of height, from startPx down. */
export function fittedBlocks(
  items: readonly string[],
  ctx: FrameContext,
  room: number,
): TextBlock[] {
  return largestFit({
    fromPx: startPx(ctx),
    minPx: ctx.minTextPx,
    build: (px) => ({
      px,
      blocks: items.map((text, index) => itemBlock(ctx, { text, index }, px)),
    }),
    // Every item at the one size: a list in mixed sizes reads as a mistake.
    fits: ({ px, blocks }) =>
      blocks.every((b) => b.sizePx >= px) && stackHeight(blocks, itemGap(ctx, blocks)) <= room,
  }).blocks;
}

export interface Row {
  readonly block: TextBlock;
  readonly top: number;
  readonly body: Box;
  readonly accent: boolean;
  /** `win` / `lose` colouring for the bullet and text (actions only). */
  readonly tone?: DisplayColor;
}

export function rowItems({ block, top, body, accent, tone }: Row): DisplayItem[] {
  const px = block.sizePx;
  const bullet = dot({
    cx: body.x + Math.round(px * 0.2),
    cy: top + px * 0.55,
    r: Math.round(px * 0.16),
    fill: tone ?? (accent ? 'accent' : 'neutral'),
  });
  const text = block.items.map((item) => ({
    ...item,
    y: item.y + top,
    ...(tone === undefined ? {} : { color: tone }),
  }));
  return [bullet, ...text];
}
