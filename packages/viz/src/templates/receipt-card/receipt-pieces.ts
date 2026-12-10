import type { FrameContext } from '../../domain/template.js';
import { fitText, lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont, type ThemeFont } from '../../domain/theme.js';
import { largestFit } from '../../layout/fit-size.js';
import { textBlock } from '../../layout/text-items.js';
import {
  avatarItems,
  avatarSize,
  pieceGap,
  stackHeight,
  textPiece,
  type Column,
  type Piece,
} from './card-stack.js';
import type { ReceiptCardData } from './slots.schema.js';

interface LineOptions {
  readonly text: string;
  readonly path: string;
  readonly maxLines: number;
  readonly color?: 'accent' | 'neutral' | 'text';
  readonly preferredPx?: number;
  readonly font?: ThemeFont;
}

/** A small line of text across the column (meta lines, the url). */
export function linePiece(ctx: FrameContext, column: Column, o: LineOptions): Piece {
  return textPiece(
    textBlock(ctx, {
      text: o.text,
      path: o.path,
      ...{ x: column.x, y: 0, maxWidth: column.width },
      preferredPx: o.preferredPx ?? ctx.minTextPx,
      font: o.font ?? bodyFont(ctx.theme),
      maxLines: o.maxLines,
      color: o.color ?? 'neutral',
    }),
  );
}

/** "source · date", or the source alone. */
export function sourceLine(data: ReceiptCardData): string {
  return data.date === undefined ? data.source : `${data.source} · ${data.date}`;
}

export function urlPiece(ctx: FrameContext, column: Column, data: ReceiptCardData): Piece {
  return linePiece(ctx, column, { text: data.url, path: 'data.url', maxLines: 1 });
}

interface BodyOptions {
  readonly text: string;
  readonly font: ThemeFont;
  readonly preferredPx: number;
  /** Lines it may never exceed, however much room is left. */
  readonly maxLines: number;
  /** Pieces that take room beside it on the card. */
  readonly fixed: readonly Piece[];
}

/**
 * The main text at the largest size, from `preferredPx` down, at which it fits in the lines the
 * room left by `fixed` allows (at least one).
 */
function bodyPiece(ctx: FrameContext, column: Column, o: BodyOptions): Piece {
  const left = column.room - stackHeight(o.fixed, pieceGap(ctx)) - pieceGap(ctx);
  const linesAt = (px: number): number =>
    Math.min(o.maxLines, Math.max(1, Math.floor(left / lineHeight(px))));
  const fitsAt = (px: number): boolean =>
    fitText({
      text: o.text,
      maxWidth: column.width,
      preferredPx: px,
      minPx: px,
      maxLines: linesAt(px),
    }).fits;
  const px = largestFit({
    fromPx: o.preferredPx,
    minPx: ctx.minTextPx,
    build: (p) => p,
    fits: fitsAt,
  });
  return linePiece(ctx, column, {
    ...{ text: o.text, font: o.font, preferredPx: px },
    ...{ path: 'data.text', maxLines: linesAt(px), color: 'text' },
  });
}

function headerPiece(ctx: FrameContext, column: Column, author: string | undefined): Piece {
  const size = avatarSize(ctx);
  const gap = Math.round(ctx.minTextPx * 0.3);
  const name =
    author === undefined
      ? undefined
      : textBlock(ctx, {
          text: author,
          path: 'data.author',
          ...{ x: column.x + size + gap, y: 0, maxWidth: column.width - size - gap },
          preferredPx: ctx.bodyPx,
          font: bodyFont(ctx.theme),
        });
  const nameTop = (size - (name?.height ?? 0)) / 2;
  return {
    height: size,
    place: (top) => [
      ...avatarItems(ctx, { x: column.x, y: top, name: author, fill: 'accent' }),
      ...(name?.items ?? []).map((item) => ({ ...item, y: item.y + top + nameTop })),
    ],
  };
}

/** A post: avatar and author, the text, then "source · date" and the url. */
export function postPieces(ctx: FrameContext, column: Column, data: ReceiptCardData): Piece[] {
  const header = headerPiece(ctx, column, data.author);
  const footer = linePiece(ctx, column, {
    text: sourceLine(data),
    path: 'data.source',
    maxLines: 2,
  });
  const url = urlPiece(ctx, column, data);
  const body = bodyPiece(ctx, column, {
    fixed: [header, footer, url],
    text: data.text ?? '',
    font: bodyFont(ctx.theme),
    preferredPx: Math.round(ctx.bodyPx * 1.3),
    maxLines: 7,
  });
  return [header, body, footer, url];
}

function bylineText(data: ReceiptCardData): string | undefined {
  const parts = [data.author, data.date].filter((p): p is string => p !== undefined);
  return parts.length === 0 ? undefined : parts.join(' · ');
}

/** A headline: the source in the accent colour, the headline big, then byline and url. */
export function headlinePieces(ctx: FrameContext, column: Column, data: ReceiptCardData): Piece[] {
  const source = linePiece(ctx, column, {
    ...{ text: data.source, path: 'data.source', maxLines: 2, color: 'accent' },
    preferredPx: ctx.bodyPx,
  });
  const byline = bylineText(data);
  const path = data.author === undefined ? 'data.date' : 'data.author';
  const meta =
    byline === undefined ? [] : [linePiece(ctx, column, { text: byline, path, maxLines: 2 })];
  const url = urlPiece(ctx, column, data);
  const headline = bodyPiece(ctx, column, {
    fixed: [source, ...meta, url],
    text: data.text ?? '',
    font: displayFont(ctx.theme),
    preferredPx: Math.round(ctx.bodyPx * 1.6),
    maxLines: 5,
  });
  return [source, headline, ...meta, url];
}
