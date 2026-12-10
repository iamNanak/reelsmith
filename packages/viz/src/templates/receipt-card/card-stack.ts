import { fadeItem, type DisplayColor, type DisplayItem } from '../../domain/display-list.js';
import type { FrameContext } from '../../domain/template.js';
import { displayFont } from '../../domain/theme.js';
import { dot } from '../../layout/shapes.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';

/** One part of the card, stacked top to bottom: its height, and its items once placed. */
export interface Piece {
  readonly height: number;
  readonly place: (top: number) => DisplayItem[];
}

/** The card's inner column, inside its padding. */
export interface Column {
  readonly x: number;
  readonly width: number;
  /** Height the pieces may take in all. */
  readonly room: number;
  /** The card's padding around the column. */
  readonly padding: number;
}

export function pieceGap(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * 0.25);
}

/** A text block laid out from y = 0, as a piece. */
export function textPiece(block: TextBlock): Piece {
  return {
    height: block.height,
    place: (top) => block.items.map((item) => ({ ...item, y: item.y + top })),
  };
}

/** A piece that fades in by `shown` (0 hides it); its room is kept either way. */
export function fadedPiece(piece: Piece, shown: number): Piece {
  return {
    height: piece.height,
    place: (top) => (shown <= 0 ? [] : piece.place(top).map((item) => fadeItem(item, shown))),
  };
}

export function stackHeight(pieces: readonly Piece[], gap: number): number {
  return pieces.reduce((sum, p) => sum + p.height, 0) + gap * Math.max(0, pieces.length - 1);
}

export function placeStack(pieces: readonly Piece[], top: number, gap: number): DisplayItem[] {
  let y = top;
  return pieces.flatMap((piece) => {
    const items = piece.place(y);
    y += piece.height + gap;
    return items;
  });
}

/** Avatar diameter: room for a letter at the minimum text size. */
export function avatarSize(ctx: FrameContext): number {
  return Math.round(Math.max(ctx.minTextPx * 1.4, ctx.bodyPx * 1.2));
}

/** The first letter or digit of a name or @handle, upper-cased. */
export function initialOf(name: string): string | undefined {
  return /[\p{L}\p{N}]/u.exec(name)?.[0]?.toLocaleUpperCase();
}

export interface AvatarOptions {
  readonly x: number;
  readonly y: number;
  /** The name whose initial it shows; none draws a plain circle. */
  readonly name: string | undefined;
  readonly fill: DisplayColor;
  /** Diameter; avatarSize by default. */
  readonly size?: number;
}

/** A circle with the name's initial, or a plain circle without a name. */
export function avatarItems(ctx: FrameContext, o: AvatarOptions): DisplayItem[] {
  const size = o.size ?? avatarSize(ctx);
  const circle = dot({ cx: o.x + size / 2, cy: o.y + size / 2, r: size / 2, fill: o.fill });
  const letter = o.name === undefined ? undefined : initialOf(o.name);
  if (letter === undefined) return [circle];
  const letterPx = Math.max(ctx.minTextPx, Math.round(size * 0.5));
  const block = textBlock(ctx, {
    text: letter,
    path: 'data.author',
    ...{ x: o.x + size / 2, y: o.y + (size - letterPx) / 2, maxWidth: size },
    preferredPx: letterPx,
    font: displayFont(ctx.theme),
    align: 'center',
    color: o.fill === 'accent' ? 'background' : 'text',
  });
  return [circle, ...block.items];
}
