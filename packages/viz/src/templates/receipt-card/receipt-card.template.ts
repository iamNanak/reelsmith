import type { DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { reportTooDense } from '../../layout/reveal.js';
import { pieceGap, placeStack, stackHeight, type Column, type Piece } from './card-stack.js';
import { chatPieces } from './chat-pieces.js';
import { headlinePieces, postPieces } from './published-pieces.js';
import { ReceiptCardSlots, type ReceiptCardData } from './slots.schema.js';

interface Card {
  readonly x: number;
  readonly width: number;
  readonly padding: number;
}

/** The card: 85% of a tall frame's width, about as wide as it is tall on wide ones; in the box. */
function cardFrame(ctx: FrameContext): Card {
  const { box, size } = ctx;
  const tall = size.height > size.width;
  const wanted = tall ? size.width * 0.85 : Math.max(box.height * 1.15, ctx.minTextPx * 16);
  const width = Math.round(Math.min(box.width, wanted));
  const x = Math.round(box.x + (box.width - width) / 2);
  return { x, width, padding: Math.round(ctx.minTextPx * (tall ? 0.5 : 0.35)) };
}

/** Room kept under a full-screen card, so it never sits on the box's bottom edge. */
function bottomGap(ctx: FrameContext): number {
  return ctx.layout === 'full-screen' ? ctx.minTextPx : 0;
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
  const room = box.height - bottomGap(ctx);
  const column = {
    x: card.x + card.padding,
    width: card.width - 2 * card.padding,
    room: room - 2 * card.padding,
    padding: card.padding,
  };
  const pieces = piecesFor(data, ctx, column);
  const height = stackHeight(pieces, pieceGap(ctx)) + 2 * card.padding;
  if (height > room) reportTooDense(ctx, 'data', `This ${data.kind}`);
  const centred = Math.min((box.height - height) / 2, room - height);
  const top = Math.round(box.y + Math.max(0, centred));
  const background: DisplayItem = {
    kind: 'rect',
    ...{ x: card.x, y: top, width: card.width, height },
    fill: 'neutral',
    radius: Math.round(ctx.minTextPx * 0.5),
    opacity: 0.22,
  };
  return [background, ...placeStack(pieces, top + card.padding, pieceGap(ctx))];
}

export const receiptCardTemplate = defineTemplate({
  id: 'receipt-card',
  summary:
    'A receipt: our own card showing a real public post, news headline or chat the agent fetched, with its source and url; it fills a 9:16 cover. Chat senders stay anonymous unless named. Data: kind ("post" | "headline" | "chat"), source (site or platform), author?, text (post, headline; ≤ 200), messages[1–4]{author?, text} (chat), date?, url (short enough for one line), image? (post, headline: the lead picture, og:image, as an image path on disk; drawn big at the top), logo? (the site icon as an image path on disk; drawn left of the source)',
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
