import type { DisplayItem } from '../../domain/display-list.js';
import type { FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { newestRevealed, revealProgress } from '../../layout/reveal.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import { avatarItems, avatarSize, fadedPiece, type Column, type Piece } from './card-stack.js';
import { linePiece, sourceLine, urlPiece } from './receipt-pieces.js';
import type { ChatMessageData, ReceiptCardData } from './slots.schema.js';

interface Message {
  readonly ctx: FrameContext;
  readonly column: Column;
  readonly message: ChatMessageData;
  readonly index: number;
}

function bubblePadding(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * 0.15);
}

/** The sender's name (when known) over the message, from y = 0 inside the bubble. */
function bubbleText(m: Message, x: number, width: number): TextBlock[] {
  const { ctx, message } = m;
  const path = `data.messages[${String(m.index)}]`;
  const common = { x, maxWidth: width, font: bodyFont(ctx.theme) };
  const name =
    message.author === undefined
      ? undefined
      : textBlock(ctx, {
          ...common,
          ...{ text: message.author, path: `${path}.author`, y: 0 },
          preferredPx: ctx.minTextPx,
        });
  const text = textBlock(ctx, {
    ...common,
    ...{ text: message.text, path: `${path}.text`, y: name?.height ?? 0 },
    preferredPx: ctx.bodyPx,
    maxLines: 3,
  });
  if (name === undefined) return [text];
  return [{ ...name, items: name.items.map((item) => ({ ...item, opacity: 0.7 })) }, text];
}

/** One message: a small avatar (grey and blank when anonymous) beside its bubble. */
function messagePiece(m: Message, accent: boolean): Piece {
  const { ctx, column } = m;
  const size = avatarSize(ctx);
  const pad = bubblePadding(ctx);
  const bubbleX = column.x + size + Math.round(ctx.minTextPx * 0.25);
  const bubbleWidth = column.x + column.width - bubbleX;
  const blocks = bubbleText(m, bubbleX + pad, bubbleWidth - 2 * pad);
  const textHeight = blocks.reduce((sum, b) => sum + b.height, 0);
  const height = Math.max(size, textHeight + 2 * pad);
  const named = m.message.author !== undefined;
  const textTop = (height - textHeight) / 2;
  return {
    height,
    place: (top): DisplayItem[] => [
      ...avatarItems(ctx, {
        ...{ x: column.x, y: top, name: m.message.author },
        fill: named && accent ? 'accent' : 'neutral',
      }),
      {
        kind: 'rect',
        x: bubbleX,
        y: top,
        width: bubbleWidth,
        height,
        fill: 'neutral',
        radius: pad * 2,
        opacity: 0.3,
      },
      ...blocks.flatMap((b) => b.items.map((item) => ({ ...item, y: item.y + top + textTop }))),
    ],
  };
}

/** The newest named sender on screen, whose avatar is drawn in the accent colour. */
function newestNamed(messages: readonly ChatMessageData[], newest: number): number {
  return messages.findLastIndex((m, index) => index <= newest && m.author !== undefined);
}

/** Chat bubbles appearing one by one (the newest named sender's avatar in accent), then source and url. */
export function chatPieces(ctx: FrameContext, column: Column, data: ReceiptCardData): Piece[] {
  const messages = data.messages ?? [];
  const newest = newestNamed(messages, newestRevealed(ctx, messages.length));
  const bubbles = messages.map((message, index) =>
    fadedPiece(
      messagePiece({ ctx, column, message, index }, index === newest),
      revealProgress(ctx, index, messages.length),
    ),
  );
  const footer = linePiece(ctx, column, {
    text: sourceLine(data),
    path: 'data.source',
    maxLines: 2,
  });
  return [...bubbles, footer, urlPiece(ctx, column, data)];
}
