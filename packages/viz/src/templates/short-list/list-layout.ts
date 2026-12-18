import type { DisplayColor, DisplayItem } from '../../domain/display-list.js';
import { pictureItems, type Picture } from '../../domain/picture.js';
import { listItems, type ShortListData } from './slots.schema.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont } from '../../domain/theme.js';
import { largestFit } from '../../layout/fit-size.js';
import { dot } from '../../layout/shapes.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';

/** Room left of an item at `px` for its bullet. */
function bulletRoom(px: number): number {
  return Math.round(px * 0.7);
}

/** Side of a row's picture: a little taller than the text line beside it. */
function pictureSide(px: number): number {
  return Math.round(lineHeight(px) * 1.3);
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

/**
 * Space between items, growing with them from the label-size gap. With pictures the rows are
 * already taller than their text, so the gap shrinks to keep four pictured rows on a lower plate.
 */
export function itemGap(ctx: FrameContext, blocks: readonly TextBlock[], pictured = false): number {
  const px = blocks[0]?.sizePx ?? ctx.bodyPx;
  return Math.round((ctx.minTextPx * (pictured ? 0.09 : 0.3) * px) / ctx.bodyPx);
}

/** One item's text at `preferredPx`, laid out from y = 0; placed later by its offset. */
export function itemBlock(
  ctx: FrameContext,
  item: { readonly text: string; readonly index: number; readonly pictured?: boolean },
  preferredPx: number,
): TextBlock {
  const { text, index, pictured = false } = item;
  const side = pictured ? pictureSide(preferredPx) : 0;
  const room = bulletRoom(preferredPx) + (pictured ? side + Math.round(preferredPx * 0.3) : 0);
  const block = textBlock(ctx, {
    text,
    path: `data.items[${String(index)}]`,
    ...{ x: ctx.box.x + room, y: 0, maxWidth: ctx.box.width - room },
    preferredPx,
    font: bodyFont(ctx.theme),
    // A cover's tall box takes a third line, so the items can be bigger.
    maxLines: ctx.layout === 'full-screen' ? 3 : 2,
  });
  return pictured ? tallerRow(block, side) : block;
}

/** A row at least `side` tall (its picture); the text is centred in the extra height. */
function tallerRow(block: TextBlock, side: number): TextBlock {
  if (block.height >= side) return block;
  const lift = (side - block.height) / 2;
  return { ...block, height: side, items: block.items.map((t) => ({ ...t, y: t.y + lift })) };
}

/**
 * True when the pictures would be smaller than 1.4 x the minimum text size: they are then left out
 * (with a warning) rather than drawn as specks.
 */
export function dropsPictures(
  ctx: FrameContext,
  blocks: readonly TextBlock[],
  pictured: boolean,
): boolean {
  if (!pictured) return false;
  const px = blocks[0]?.sizePx ?? ctx.bodyPx;
  if (pictureSide(px) >= 1.4 * ctx.minTextPx) return false;
  ctx.report({
    severity: 'warning',
    code: 'PICTURES_DROPPED',
    path: 'data',
    message: 'No room for the item pictures here; they are left out.',
    hint: 'Use full-screen, or fewer/shorter items, to keep the pictures.',
  });
  return true;
}

/** The items with their pictures taken away. */
export function withoutPictures(items: ShortListData['items']): string[] {
  return listItems(items).map((item) => item.text);
}

export function stackHeight(blocks: readonly TextBlock[], gap: number): number {
  return blocks.reduce((sum, b) => sum + b.height, 0) + gap * (blocks.length - 1);
}

/** Items as large as fit `room` px of height, from startPx down. */
export function fittedBlocks(
  items: readonly { readonly text: string; readonly pictured: boolean }[],
  ctx: FrameContext,
  room: number,
): TextBlock[] {
  const pictured = items.some((item) => item.pictured);
  return largestFit({
    fromPx: startPx(ctx),
    minPx: ctx.minTextPx,
    build: (px) => ({
      px,
      blocks: items.map(({ text, pictured }, index) =>
        itemBlock(ctx, { text, index, pictured }, px),
      ),
    }),
    // Every item at the one size: a list in mixed sizes reads as a mistake.
    fits: ({ px, blocks }) =>
      blocks.every((b) => b.sizePx >= px) &&
      stackHeight(blocks, itemGap(ctx, blocks, pictured)) <= room,
  }).blocks;
}

export interface Row {
  readonly block: TextBlock;
  readonly top: number;
  readonly body: Box;
  readonly accent: boolean;
  /** `win` / `lose` colouring for the bullet and text (actions only). */
  readonly tone?: DisplayColor;
  /** A picture drawn between the bullet and the text. */
  readonly picture?: Picture;
}

/** A row's bullet and picture (`lead`), and its text lines, apart so a text swap redraws only text. */
export function rowParts({ block, top, body, accent, tone, picture }: Row): {
  lead: DisplayItem[];
  text: DisplayItem[];
} {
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
  const side = pictureSide(px);
  const box = {
    x: body.x + bulletRoom(px),
    y: top + (block.height - side) / 2,
    width: side,
    height: side,
  };
  const art = picture === undefined ? [] : pictureItems(picture, { box, color: 'text' });
  return { lead: [bullet, ...art], text };
}

export function rowItems(row: Row): DisplayItem[] {
  const { lead, text } = rowParts(row);
  return [...lead, ...text];
}
