import type { DisplayItem } from '../../domain/display-list.js';
import type { FrameContext } from '../../domain/template.js';
import { fitText, lineHeight } from '../../domain/text-fit.js';
import { bodyFont, type ThemeFont } from '../../domain/theme.js';
import { largestFit } from '../../layout/fit-size.js';
import { textBlock } from '../../layout/text-items.js';
import { pieceGap, stackHeight, textPiece, type Column, type Piece } from './card-stack.js';
import type { ReceiptCardData } from './slots.schema.js';

/** A picture filling its box from the middle, uncropped beyond the box's shape. */
export const CENTRED = { zoom: 1, x: 0.5, y: 0.5 } as const;

export interface LineOptions {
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

/** A line naming the source, with the site's logo (when given) left of it. */
export function sourcePiece(
  ctx: FrameContext,
  column: Column,
  o: LineOptions & { readonly logo: string | undefined },
): Piece {
  if (o.logo === undefined) return linePiece(ctx, column, o);
  const logo = o.logo;
  const size = o.preferredPx ?? ctx.minTextPx;
  const gap = Math.round(size * 0.3);
  const text = linePiece(
    ctx,
    { ...column, x: column.x + size + gap, width: column.width - size - gap },
    o,
  );
  const logoTop = (Math.min(text.height, lineHeight(size)) - size) / 2;
  return {
    height: Math.max(size, text.height),
    place: (top): DisplayItem[] => [
      {
        kind: 'image',
        ref: logo,
        x: column.x,
        y: top + logoTop,
        width: size,
        height: size,
        cover: CENTRED,
      },
      ...text.place(top),
    ],
  };
}

/** "source · date", or the source alone. */
export function sourceLine(data: ReceiptCardData): string {
  return data.date === undefined ? data.source : `${data.source} · ${data.date}`;
}

export function urlPiece(ctx: FrameContext, column: Column, data: ReceiptCardData): Piece {
  return linePiece(ctx, column, { text: data.url, path: 'data.url', maxLines: 1 });
}

export interface BodyOptions {
  readonly text: string;
  readonly font: ThemeFont;
  readonly preferredPx: number;
  /** Lines it may never exceed, however much room is left. */
  readonly maxLines: number;
  /** Where the text came from, for issues; `data.text` by default. */
  readonly path?: string;
}

interface BodyFit {
  readonly px: number;
  readonly lines: number;
  readonly fits: boolean;
}

/**
 * The main text's size: the largest, from `preferredPx` down, at which it fits in the lines that
 * `room` allows (at least one).
 */
function bodyFit(ctx: FrameContext, column: Column, o: BodyOptions & { room: number }): BodyFit {
  const linesAt = (px: number): number =>
    Math.min(o.maxLines, Math.max(1, Math.floor(o.room / lineHeight(px))));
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
  return { px, lines: linesAt(px), fits: fitsAt(px) && lineHeight(px) <= o.room };
}

/** A card: pieces above the main text, the main text, pieces below it. */
export interface CardParts {
  readonly before: readonly Piece[];
  readonly body: BodyOptions;
  readonly after: readonly Piece[];
  /** Wraps the fitted main text (the spoken-word highlight). */
  readonly mark?: (main: Piece) => Piece;
}

/** Room the main text has once the other parts take theirs. */
function bodyRoom(ctx: FrameContext, column: Column, parts: CardParts): number {
  const gap = pieceGap(ctx);
  return column.room - stackHeight([...parts.before, ...parts.after], gap) - gap;
}

/** True when the main text fits the room the column leaves it, at the minimum size or more. */
export function bodyFits(ctx: FrameContext, column: Column, parts: CardParts): boolean {
  return bodyFit(ctx, column, { ...parts.body, room: bodyRoom(ctx, column, parts) }).fits;
}

/** The card's pieces, the main text as large as fits the column's room. */
export function cardPieces(ctx: FrameContext, column: Column, parts: CardParts): Piece[] {
  const { body } = parts;
  const fit = bodyFit(ctx, column, { ...body, room: bodyRoom(ctx, column, parts) });
  const main = linePiece(ctx, column, {
    ...{ text: body.text, font: body.font, preferredPx: fit.px },
    ...{ path: body.path ?? 'data.text', maxLines: fit.lines, color: 'text' },
  });
  return [...parts.before, parts.mark?.(main) ?? main, ...parts.after];
}
