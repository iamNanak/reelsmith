import { bleedBox } from '../../domain/bleed.js';
import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { reportTooDense } from '../../layout/reveal.js';
import { pieceGap, placeStack, stackHeight, type Column, type Piece } from './card-stack.js';
import { chatPieces } from './chat-pieces.js';
import { headlinePieces, postPieces } from './published-pieces.js';
import { quotePieces } from './quote-pieces.js';
import { ReceiptCardSlots, type ReceiptCardData } from './slots.schema.js';

interface Card {
  readonly x: number;
  readonly width: number;
  readonly padding: number;
}

/** A quote card is as wide as the reference's, so its long excerpt keeps its lines. */
function tallShare(data: ReceiptCardData): number {
  return data.excerpt === undefined ? 0.85 : 0.92;
}

/** The card: 85% (a quote 92%) of a tall frame's width, about square on wide ones; in the box. */
function cardFrame(ctx: FrameContext, data: ReceiptCardData): Card {
  const { box, size } = ctx;
  const tall = size.height > size.width;
  const wanted = tall
    ? size.width * tallShare(data)
    : Math.max(box.height * 1.15, ctx.minTextPx * 16);
  const width = Math.round(Math.min(box.width, wanted));
  const x = Math.round(box.x + (box.width - width) / 2);
  return { x, width, padding: Math.round(ctx.minTextPx * (tall ? 0.5 : 0.35)) };
}

/** Room kept under a full-screen card, so it never sits on the box's bottom edge. */
function bottomGap(ctx: FrameContext): number {
  return ctx.layout === 'full-screen' ? ctx.minTextPx : 0;
}

function piecesFor(data: ReceiptCardData, ctx: FrameContext, column: Column): Piece[] {
  if (data.kind !== 'chat' && data.excerpt !== undefined) return quotePieces(ctx, column, data);
  switch (data.kind) {
    case 'post':
      return postPieces(ctx, column, data);
    case 'headline':
      return headlinePieces(ctx, column, data);
    case 'chat':
      return chatPieces(ctx, column, data);
  }
}

interface Laid {
  readonly pieces: Piece[];
  readonly height: number;
  readonly room: number;
  readonly tight: boolean;
}

/** The card's pieces in `room`; `tight` when something did not fit (its issues kept quiet). */
function layOut(data: ReceiptCardData, ctx: FrameContext, room: number): Laid {
  const card = cardFrame(ctx, data);
  let issues = 0;
  const quiet = { ...ctx, report: () => (issues += 1) };
  const column = {
    x: card.x + card.padding,
    width: card.width - 2 * card.padding,
    room: room - 2 * card.padding,
    padding: card.padding,
  };
  const pieces = piecesFor(data, quiet, column);
  const height = stackHeight(pieces, pieceGap(ctx)) + 2 * card.padding;
  return { pieces, height, room, tight: issues > 0 || height > room };
}

/** With the gap under the card when everything fits, else in the whole box (issues reported). */
function laidOut(data: ReceiptCardData, ctx: FrameContext): Laid {
  const gapped = layOut(data, ctx, ctx.box.height - bottomGap(ctx));
  if (!gapped.tight) return gapped;
  const whole = layOut(data, ctx, ctx.box.height);
  if (!whole.tight) return whole;
  const card = cardFrame(ctx, data);
  const column = {
    x: card.x + card.padding,
    width: card.width - 2 * card.padding,
    room: ctx.box.height - 2 * card.padding,
    padding: card.padding,
  };
  // Again with the real reporter, so the agent hears what does not fit.
  return { ...whole, pieces: piecesFor(data, ctx, column) };
}

function frame(data: ReceiptCardData, ctx: FrameContext): DisplayItem[] {
  const { box } = ctx;
  const card = cardFrame(ctx, data);
  const { pieces, height, room } = laidOut(data, ctx);
  if (height > box.height) reportTooDense(ctx, 'data', `This ${data.kind}`);
  const centred = Math.min((box.height - height) / 2, room - height);
  const top = Math.round(box.y + Math.max(0, centred));
  const items = placeStack(pieces, top + card.padding, pieceGap(ctx));
  const behind = backdropPicture(data, ctx, items);
  const background: DisplayItem = {
    kind: 'rect',
    ...{ x: card.x, y: top, width: card.width, height },
    ...(behind.length === 0
      ? { fill: 'neutral', opacity: 0.22 }
      : { fill: 'background', opacity: 0.9 }),
    radius: Math.round(ctx.minTextPx * 0.5),
  };
  return [...behind, background, ...items];
}

/** Dimmed over the cover's dark backdrop, so the card on top stays the thing to read. */
const BEHIND_OPACITY = 0.5;

/**
 * The lead picture behind the card, filling the frame and dimmed, when the card had no room
 * for it on top (a long headline above the captions).
 */
function backdropPicture(
  data: ReceiptCardData,
  ctx: FrameContext,
  items: readonly DisplayItem[],
): DisplayItem[] {
  const ref = data.image;
  if (ref === undefined || ctx.layout !== 'full-screen') return [];
  if (items.some((item) => item.kind === 'image' && item.ref === ref)) return [];
  const picture: DisplayItem = {
    kind: 'image',
    ref,
    ...bleedBox(ctx.layout, ctx.size),
    cover: { zoom: 1, x: 0.5, y: 0.5 },
  };
  return [fadeItem(picture, BEHIND_OPACITY * ctx.motion.entry)];
}

export const receiptCardTemplate = defineTemplate({
  id: 'receipt-card',
  summary:
    'A receipt: our own card showing a real public post, news headline or chat the agent fetched, with its source and url; it fills a 9:16 cover. Chat senders stay anonymous unless named. Data: kind ("post" | "headline" | "chat"), source (site or platform), author?, text (post, headline; ≤ 200), messages[1–4]{author?, text} (chat), date?, excerpt? (post, headline: ≤ 200 chars copied word for word from the page, shown in quotes; the words the speaker reads get a marker that follows the speech, so anchor the card on the line that reads them; a quoted card shows source · date, the headline and the quote, with the picture behind it and the link only in the record), url (short enough for one line), image? (post, headline: the lead picture, og:image, as an image path on disk; drawn big at the top), logo? (the site icon as an image path on disk; drawn left of the source)',
  layouts: ['full-screen', 'split', 'face-circle', 'behind-speaker'],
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
