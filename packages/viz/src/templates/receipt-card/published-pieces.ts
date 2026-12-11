import type { FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock } from '../../layout/text-items.js';
import { avatarItems, type Column, type Piece } from './card-stack.js';
import { withLeadImage } from './lead-image.js';
import { linePiece, sourceLine, sourcePiece, urlPiece, type CardParts } from './receipt-pieces.js';
import type { ReceiptCardData } from './slots.schema.js';

/** The post's avatar and author, sized up with the card. */
export function headerPiece(ctx: FrameContext, column: Column, author: string | undefined): Piece {
  const size = Math.round(Math.max(ctx.minTextPx * 1.4, ctx.bodyPx * 1.8));
  const gap = Math.round(ctx.minTextPx * 0.3);
  const name =
    author === undefined
      ? undefined
      : textBlock(ctx, {
          text: author,
          path: 'data.author',
          ...{ x: column.x + size + gap, y: 0, maxWidth: column.width - size - gap },
          preferredPx: Math.round(ctx.bodyPx * 1.3),
          font: bodyFont(ctx.theme),
        });
  const nameTop = (size - (name?.height ?? 0)) / 2;
  return {
    height: size,
    place: (top) => [
      ...avatarItems(ctx, { x: column.x, y: top, name: author, fill: 'accent', size }),
      ...(name?.items ?? []).map((item) => ({ ...item, y: item.y + top + nameTop })),
    ],
  };
}

function postParts(ctx: FrameContext, column: Column, data: ReceiptCardData): CardParts {
  const footer = sourcePiece(ctx, column, {
    ...{ text: sourceLine(data), path: 'data.source', maxLines: 2, logo: data.logo },
  });
  return {
    before: [headerPiece(ctx, column, data.author)],
    body: {
      text: data.text ?? '',
      font: bodyFont(ctx.theme),
      preferredPx: Math.round(ctx.bodyPx * 2.6),
      maxLines: 7,
    },
    after: [footer, urlPiece(ctx, column, data)],
  };
}

/** A post: the lead picture, avatar and author, the text, then "source · date" and the url. */
export function postPieces(ctx: FrameContext, column: Column, data: ReceiptCardData): Piece[] {
  return withLeadImage(ctx, column, { parts: postParts(ctx, column, data), image: data.image });
}

function bylineText(data: ReceiptCardData): string | undefined {
  const parts = [data.author, data.date].filter((p): p is string => p !== undefined);
  return parts.length === 0 ? undefined : parts.join(' · ');
}

function headlineParts(ctx: FrameContext, column: Column, data: ReceiptCardData): CardParts {
  const source = sourcePiece(ctx, column, {
    ...{ text: data.source, path: 'data.source', maxLines: 2, color: 'accent' },
    ...{ preferredPx: ctx.bodyPx, logo: data.logo },
  });
  const byline = bylineText(data);
  const path = data.author === undefined ? 'data.date' : 'data.author';
  const meta =
    byline === undefined ? [] : [linePiece(ctx, column, { text: byline, path, maxLines: 2 })];
  return {
    before: [source],
    body: {
      text: data.text ?? '',
      font: displayFont(ctx.theme),
      preferredPx: Math.round(ctx.bodyPx * 3.2),
      maxLines: 6,
    },
    after: [...meta, urlPiece(ctx, column, data)],
  };
}

/** A headline: the lead picture, the source in the accent colour, the headline big, byline and url. */
export function headlinePieces(ctx: FrameContext, column: Column, data: ReceiptCardData): Piece[] {
  return withLeadImage(ctx, column, { parts: headlineParts(ctx, column, data), image: data.image });
}
