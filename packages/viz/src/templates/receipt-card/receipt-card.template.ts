import type { DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { reportTooDense } from '../../layout/reveal.js';
import { pieceGap, placeStack, stackHeight, type Column, type Piece } from './card-stack.js';
import { chatPieces } from './chat-pieces.js';
import { headlinePieces, postPieces } from './receipt-pieces.js';
import { ReceiptCardSlots, type ReceiptCardData } from './slots.schema.js';

interface Card {
  readonly x: number;
  readonly width: number;
  readonly padding: number;
}

/** The card: the box's width on tall frames, about as wide as it is tall on wide ones. */
function cardFrame(ctx: FrameContext): Card {
  const { box } = ctx;
  const width = Math.round(Math.min(box.width, Math.max(box.height * 1.15, ctx.minTextPx * 16)));
  const x = Math.round(box.x + (box.width - width) / 2);
  return { x, width, padding: Math.round(ctx.minTextPx * 0.35) };
}

function piecesFor(data: ReceiptCardData, ctx: FrameContext, column: Column): Piece[] {
  switch (data.kind) {
    case 'post':
      return postPieces(ctx, column, data);
    case 'headline':
      return headlinePieces(ctx, column, data);
    case 'chat':
      return chatPieces(ctx, column, data);
  }
}

function frame(data: ReceiptCardData, ctx: FrameContext): DisplayItem[] {
  const { box } = ctx;
  const card = cardFrame(ctx);
  const column = {
    x: card.x + card.padding,
    width: card.width - 2 * card.padding,
    room: box.height - 2 * card.padding,
  };
  const pieces = piecesFor(data, ctx, column);
  const gap = pieceGap(ctx);
  const height = stackHeight(pieces, gap) + 2 * card.padding;
  if (height > box.height) reportTooDense(ctx, 'data', `This ${data.kind}`);
  const top = Math.round(box.y + Math.max(0, (box.height - height) / 2));
  const background: DisplayItem = {
    kind: 'rect',
    ...{ x: card.x, y: top, width: card.width, height },
    fill: 'neutral',
    radius: Math.round(ctx.minTextPx * 0.5),
    opacity: 0.22,
  };
  return [background, ...placeStack(pieces, top + card.padding, gap)];
}

export const receiptCardTemplate = defineTemplate({
  id: 'receipt-card',
  summary:
    'A receipt: our own plain card showing a real public post, news headline or chat the agent fetched, with its source and url (no logos, no pictures; chat senders stay anonymous unless named). Data: kind ("post" | "headline" | "chat"), source (site or platform), author?, text (post, headline; ≤ 200), messages[1–4]{author?, text} (chat), date?, url (short enough for one line)',
  layouts: ['full-screen', 'split'],
  slots: ReceiptCardSlots,
  example: {
    kind: 'post',
    source: 'X',
    author: '@naval',
    text: 'Learn to sell. Learn to build. Do both and you win.',
    date: '2019',
    url: 'x.com/naval',
  },
  frame,
});
