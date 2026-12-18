import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { itemStarts, newestStarted, progressFrom, reportTooDense } from '../../layout/reveal.js';
import { withTitle } from '../../layout/title.js';
import { boardFrame } from './list-actions.js';
import { bottomGap, fittedBlocks, itemGap, rowItems, stackHeight } from './list-layout.js';
import { ShortListSlots, type ShortListData } from './slots.schema.js';

/** Today's list: items build in as their first word is spoken; the newest is the accent. */
function plainFrame(data: ShortListData, ctx: FrameContext): DisplayItem[] {
  const room = withTitle(ctx, data.title).body.height - bottomGap(ctx);
  const blocks = fittedBlocks(data.items, ctx, room);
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

function frame(data: ShortListData, ctx: FrameContext): DisplayItem[] {
  return data.actions === undefined || data.actions.length === 0
    ? plainFrame(data, ctx)
    : boardFrame(data, ctx);
}

export const shortListTemplate = defineTemplate({
  id: 'short-list',
  summary:
    'A short bullet list that builds in item by item as the speaker says each one (start each item with the word spoken); the newest is highlighted. Fits a lower plate; big and centred as a full-screen cover. Optional actions target an item by its position ("1".."4"); a reveal shows its item on the word instead of the spoken build-in. Data: title?, items[2–4] (≤ 28 chars each, the spoken words), actions? [{atWord, do: reveal|focus|win|lose|pill|title, target (reveal/focus/win/lose): "1".."4", text?}]',
  layouts: ['lower-plate', 'top-card', 'behind-speaker', 'split', 'face-circle', 'full-screen'],
  slots: ShortListSlots,
  example: { title: 'What works', items: ['Hook fast', 'Cut pauses', 'Ask a question'] },
  actionTargets: (data) => data.items.map((_, index) => String(index + 1)),
  frame,
});
