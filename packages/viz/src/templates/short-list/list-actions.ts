import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { VisualAction } from '../../domain/steps-slot.js';
import type { FrameContext } from '../../domain/template.js';
import { itemStarts, newestStarted, progressFrom, reportTooDense } from '../../layout/reveal.js';
import { boardState, type BoardState } from '../../layout/step-effects.js';
import type { TextBlock } from '../../layout/text-items.js';
import {
  boardTitle,
  latestRevealed,
  pillItems,
  pillRoom,
  revealTargets,
  swappedText,
  toneOf,
  targetTexts,
  widestText,
} from './board-parts.js';
import {
  bottomGap,
  fittedBlocks,
  itemBlock,
  itemGap,
  dropsPictures,
  overflowDropsPictures,
  withoutPictures,
  rowParts,
  stackHeight,
} from './list-layout.js';
import { listItems, type ListItem, type ShortListData } from './slots.schema.js';

interface Board {
  readonly ctx: FrameContext;
  readonly items: readonly ListItem[];
  readonly actions: readonly VisualAction[];
  readonly state: BoardState;
}

/** The words each item is spoken as. */
const spoken = (items: readonly ListItem[]): string[] => items.map((item) => item.text);

/** How far each item has appeared: on its reveal when any item has one, else as it is spoken. */
function shownOf(board: Board): (index: number) => number {
  const { ctx, items, state } = board;
  if (state.anyReveal) return (index) => state.target(String(index + 1)).shown;
  const starts = itemStarts(ctx, spoken(items));
  return (index) => progressFrom(ctx, starts[index] ?? 0);
}

/**
 * The one accent: the newest revealed item; before any reveal fires, the last item without its
 * own reveal (those show from the entrance). Without reveals, today's newest spoken item.
 */
function accentOf(board: Board): number | undefined {
  const { ctx, items, actions, state } = board;
  if (!state.anyReveal) return newestStarted(ctx, itemStarts(ctx, spoken(items)));
  const latest = latestRevealed(state, items.length);
  if (latest !== undefined) return latest;
  const targeted = revealTargets(actions);
  return items.map((_, i) => i).findLast((i) => !targeted.has(String(i + 1)));
}

interface RowAt {
  /** Laid out for the widest text the item can show. */
  readonly block: TextBlock;
  /** The text `block` was laid out for. */
  readonly reserve: string;
  readonly index: number;
  readonly top: number;
  readonly body: Box;
  readonly accent: boolean;
}

/** One item with its actions: replaced text (old fades, new pops), tone and dim. */
function boardRow(board: Board, at: RowAt): DisplayItem[] {
  const { ctx } = board;
  const id = String(at.index + 1);
  const target = board.state.target(id);
  const item = board.items[at.index];
  const own = item?.text ?? '';
  const pictured = item?.image !== undefined;
  const blockOf = (text: string): TextBlock =>
    text === at.reserve
      ? at.block
      : itemBlock(ctx, { text, path: item?.path ?? 'data.items', pictured }, at.block.sizePx);
  const tone = toneOf(target);
  const row = (text: string) =>
    rowParts({
      ...at,
      block: blockOf(text),
      ...(tone === undefined ? {} : { tone }),
      ...(item?.image === undefined ? {} : { picture: item.image }),
    });
  const { lead, text: words } = row(target.text ?? own);
  const text = swappedText({
    ...{ own, target, items: words, box: textBox(at) },
    draw: (old) => row(old).text,
  });
  return [...lead, ...text].map((shown) => fadeItem(shown, target.dim));
}

/** Where the item's text sits: the box a replaced text pops about. */
const textBox = ({ block, top }: RowAt): Box => ({
  x: block.items[0]?.x ?? 0,
  y: top,
  width: block.width,
  height: block.height,
});

/** The text each item can show (its widest, so nothing jumps) and whether it has a picture. */
function slotsOf(items: readonly ListItem[], actions: readonly VisualAction[]) {
  return items.map((own, i) => ({
    text: widestText(targetTexts(actions, String(i + 1), own.text)),
    path: own.path,
    pictured: own.image !== undefined,
  }));
}

/** The list when `data.actions` drive it (Decisions 2 and 3); absent actions never come here. */
export function boardFrame(data: ShortListData, ctx: FrameContext): DisplayItem[] {
  const actions = data.actions ?? [];
  const items = listItems(data.items);
  const board: Board = { ctx, items, actions, state: boardState(actions, ctx) };
  const slots = slotsOf(items, actions);
  const pill = pillRoom(ctx, actions);
  const titleInput = { title: data.title, actions, state: board.state };
  const room = boardTitle(ctx, titleInput).body.height - bottomGap(ctx) - pill;
  if (overflowDropsPictures(ctx, { slots, room }))
    return boardFrame({ ...data, items: withoutPictures(data.items) }, ctx);
  const blocks = fittedBlocks(slots, ctx, room);
  const pictured = slots.some((slot) => slot.pictured);
  if (dropsPictures(ctx, blocks, pictured))
    return boardFrame({ ...data, items: withoutPictures(data.items) }, ctx);
  const gap = itemGap(ctx, blocks, pictured);
  const height = stackHeight(blocks, gap);
  const titled = boardTitle(ctx, { ...titleInput, contentHeight: height + pill });
  if (height + pill > titled.body.height)
    reportTooDense(ctx, 'data.items', `${String(blocks.length)} items`);
  const shown = shownOf(board);
  const accent = accentOf(board);
  let top = titled.body.y;
  const rows = blocks.flatMap((block, index) => {
    const reserve = slots[index]?.text ?? '';
    const at = { block, reserve, index, top, body: titled.body, accent: index === accent };
    top += block.height + gap;
    const progress = shown(index);
    return progress <= 0 ? [] : boardRow(board, at).map((item) => fadeItem(item, progress));
  });
  const pillTop = titled.body.y + height;
  return [...titled.items, ...rows, ...pillItems(board, pillTop)];
}
