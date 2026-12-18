import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { itemStarts, newestStarted, progressFrom, reportTooDense } from '../../layout/reveal.js';
import type { Box } from '../../domain/safe-area.js';
import type { TextBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { boardFrame } from './list-actions.js';
import {
  bottomGap,
  dropsPictures,
  overflowDropsPictures,
  withoutPictures,
  fittedBlocks,
  itemGap,
  rowItems,
  stackHeight,
} from './list-layout.js';
import { listItems, ShortListSlots, type ListItem, type ShortListData } from './slots.schema.js';

/** Today's list: items build in as their first word is spoken; the newest is the accent. */
function plainFrame(data: ShortListData, ctx: FrameContext): DisplayItem[] {
  const room = withTitle(ctx, data.title).body.height - bottomGap(ctx);
  const items = listItems(data.items);
  const pictured = items.some((item) => item.image !== undefined);
  const slots = items.map(({ text, path, image }) => ({
    text,
    path,
    pictured: image !== undefined,
  }));
  if (overflowDropsPictures(ctx, { slots, room }))
    return plainFrame({ ...data, items: withoutPictures(data.items) }, ctx);
  const blocks = fittedBlocks(slots, ctx, room);
  if (dropsPictures(ctx, blocks, pictured))
    return plainFrame({ ...data, items: withoutPictures(data.items) }, ctx);
  const gap = itemGap(ctx, blocks, pictured);
  const height = stackHeight(blocks, gap);
  const titled = withTitle(ctx, data.title, height);
  if (height > titled.body.height)
    reportTooDense(ctx, 'data.items', `${String(blocks.length)} items`);
  return [...titled.items, ...plainRows({ ctx, items, blocks }, { body: titled.body, gap })];
}

/** The rows, each shown as its item is spoken; the newest is the accent. */
function plainRows(
  list: { ctx: FrameContext; items: readonly ListItem[]; blocks: readonly TextBlock[] },
  place: { body: Box; gap: number },
): DisplayItem[] {
  const { ctx, items, blocks } = list;
  const starts = itemStarts(
    ctx,
    items.map((item) => item.text),
  );
  const newest = newestStarted(ctx, starts);
  let top = place.body.y;
  return blocks.flatMap((block, index) => {
    const shown = progressFrom(ctx, starts[index] ?? 0);
    const picture = items[index]?.image;
    const drawn = rowItems({
      ...{ block, top, body: place.body, accent: index === newest },
      ...(picture === undefined ? {} : { picture }),
    });
    top += block.height + place.gap;
    return shown <= 0 ? [] : drawn.map((item) => fadeItem(item, shown));
  });
}

function frame(data: ShortListData, ctx: FrameContext): DisplayItem[] {
  return data.actions === undefined || data.actions.length === 0
    ? plainFrame(data, ctx)
    : boardFrame(data, ctx);
}

export const shortListTemplate = defineTemplate({
  id: 'short-list',
  summary:
    'A short bullet list that builds in item by item as the speaker says each one (start each item with the word spoken); the newest is highlighted. Fits a lower plate; big and centred as a full-screen cover. Optional actions target an item by its position ("1".."4"); a reveal shows its item on the word instead of the spoken build-in. Data: title?, items[2–4] (≤ 28 chars each, the spoken words; or {text, image? (file path, icon:name or emoji:x, left of the text)}), actions? [{atWord, do: reveal|focus|win|lose|pill|title, target (reveal/focus/win/lose): "1".."4", text?}]',
  layouts: ['lower-plate', 'top-card', 'behind-speaker', 'split', 'face-circle', 'full-screen'],
  slots: ShortListSlots,
  example: { title: 'What works', items: ['Hook fast', 'Cut pauses', 'Ask a question'] },
  actionTargets: (data) => data.items.map((_, index) => String(index + 1)),
  frame,
});
