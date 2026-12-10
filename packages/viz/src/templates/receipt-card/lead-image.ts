import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { FrameContext } from '../../domain/template.js';
import { pieceGap, stackHeight, type Column, type Piece } from './card-stack.js';
import { bodyFits, cardPieces, CENTRED, type CardParts } from './receipt-pieces.js';

/** The smallest share of its 16:9 height the lead picture shrinks to before it is dropped. */
const LEAST_SHARE = 0.5;

interface Lead {
  readonly ref: string;
  readonly height: number;
}

/** The lead picture across the card's top edge to edge, `height` tall; it fades in on entry. */
function leadPiece(ctx: FrameContext, column: Column, { ref, height }: Lead): Piece {
  const { padding } = column;
  return {
    // It starts in the card's top padding, so the padding is not counted twice.
    height: height - padding,
    place: (top): DisplayItem[] => [
      fadeItem(
        {
          kind: 'image',
          ref,
          ...{ x: column.x - padding, y: top - padding, width: column.width + 2 * padding, height },
          cover: CENTRED,
        },
        ctx.motion.entry,
      ),
    ],
  };
}

export interface LeadOptions {
  readonly parts: CardParts;
  readonly image: string | undefined;
}

/**
 * The card with its lead picture on top: the text at its own fitted size and the picture in the
 * room left, shrinking to half its 16:9 height; then the text shrinks; with no room, no picture.
 */
export function withLeadImage(ctx: FrameContext, column: Column, o: LeadOptions): Piece[] {
  const { parts, image } = o;
  if (image === undefined) return cardPieces(ctx, column, parts);
  const gap = pieceGap(ctx);
  const free = cardPieces(ctx, { ...column, room: Number.POSITIVE_INFINITY }, parts);
  const full = Math.round(((column.width + 2 * column.padding) * 9) / 16);
  const least = Math.round(full * LEAST_SHARE);
  const height = Math.min(full, column.room - stackHeight(free, gap) - gap + column.padding);
  if (height >= least) return [leadPiece(ctx, column, { ref: image, height }), ...free];
  const rest = { ...column, room: column.room - (least - column.padding) - gap };
  if (!bodyFits(ctx, rest, parts)) return cardPieces(ctx, column, parts);
  return [leadPiece(ctx, column, { ref: image, height: least }), ...cardPieces(ctx, rest, parts)];
}
