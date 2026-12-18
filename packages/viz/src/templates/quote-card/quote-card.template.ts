import type { DisplayItem, DisplayText } from '../../domain/display-list.js';
import { ENTRY_MS } from '../../domain/motion.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import { QuoteCardSlots, type QuoteCardData } from './slots.schema.js';

const DIM_OPACITY = 0.25;
const MARK_SCALE = 2.2;
const AUTHOR_OPACITY = 0.7;

/** Share of the quote lit at this moment: linear from the end of the entry to the stressed word. */
function litShare(ctx: FrameContext): number {
  const { localMs, settleMs } = ctx.motion;
  const span = Math.max(1, settleMs - ENTRY_MS);
  return Math.min(1, Math.max(0, (localMs - ENTRY_MS) / span));
}

/** The lit start of a line, by whole words; `undefined` while none of its words is lit yet. */
function litPrefix(line: string, litWords: number): string | undefined {
  if (litWords <= 0) return undefined;
  return line.split(' ').slice(0, litWords).join(' ');
}

/** Dim copy of every line, plus a bright copy of the lit words at the same spot. */
function revealItems(lines: readonly DisplayText[], share: number): DisplayItem[] {
  const total = lines.reduce((sum, line) => sum + line.text.split(' ').length, 0);
  let remaining = Math.ceil(share * total);
  const items: DisplayItem[] = lines.map((line) => ({ ...line, opacity: DIM_OPACITY }));
  for (const line of lines) {
    const words = line.text.split(' ').length;
    const prefix = litPrefix(line.text, remaining);
    remaining -= words;
    if (prefix !== undefined) items.push({ ...line, text: prefix });
  }
  return items;
}

function author(data: QuoteCardData, ctx: FrameContext): TextBlock | undefined {
  if (data.author === undefined) return undefined;
  return textBlock(ctx, {
    text: `— ${data.author}`,
    path: 'data.author',
    x: ctx.box.x,
    y: 0,
    maxWidth: ctx.box.width,
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
    color: 'text',
  });
}

function shift(block: TextBlock, y: number, opacity?: number): DisplayText[] {
  return block.items.map((item) => ({
    ...item,
    x: item.x,
    y: item.y + y,
    ...(opacity === undefined ? {} : { opacity }),
  }));
}

function frame(data: QuoteCardData, ctx: FrameContext): DisplayItem[] {
  const { box } = ctx;
  const quote = textBlock(ctx, {
    text: data.quote,
    path: 'data.quote',
    x: box.x,
    y: 0,
    maxWidth: box.width,
    preferredPx: ctx.bodyPx * 1.3,
    font: displayFont(ctx.theme),
    maxLines: 5,
  });
  const by = author(data, ctx);
  const gap = ctx.minTextPx * 0.5;
  const spare = box.height - quote.height - gap - (by === undefined ? 0 : gap + by.height);
  const mark = textBlock(ctx, {
    text: '“',
    path: 'data.quote',
    x: box.x,
    y: 0,
    maxWidth: box.width,
    preferredPx: Math.min(quote.sizePx * MARK_SCALE, Math.max(ctx.minTextPx, spare / 1.15)),
    font: displayFont(ctx.theme),
    color: 'accent',
  });
  const total = mark.height + gap + quote.height + (by === undefined ? 0 : gap + by.height);
  const top = box.y + (box.height - total) / 2;
  const quoteY = top + mark.height + gap;
  const lines = shift(quote, quoteY);
  const items: DisplayItem[] = [...shift(mark, top), ...revealItems(lines, litShare(ctx))];
  if (by !== undefined) items.push(...shift(by, quoteY + quote.height + gap, AUTHOR_OPACITY));
  return items;
}

export const quoteCardTemplate = defineTemplate({
  id: 'quote-card',
  summary:
    'A pull quote that lights up word by word under a big quote mark. Data: quote (≤ 160 chars), author?',
  layouts: ['full-screen', 'behind-speaker', 'split', 'face-circle'],
  slots: QuoteCardSlots,
  example: {
    quote: 'Ship small. Ship daily. Let users tell you what is next.',
    author: 'A founder',
  },
  frame,
});
