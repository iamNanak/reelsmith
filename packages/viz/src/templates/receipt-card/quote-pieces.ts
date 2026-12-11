import type { DisplayItem } from '../../domain/display-list.js';
import type { FrameContext } from '../../domain/template.js';
import { estimateTextWidth } from '../../domain/text-fit.js';
import { bodyFont, type ThemeFont } from '../../domain/theme.js';
import { textBlock } from '../../layout/text-items.js';
import { textPiece, type Column, type Piece } from './card-stack.js';
import { headerPiece } from './published-pieces.js';
import { cardPieces, linePiece, type CardParts } from './receipt-pieces.js';
import type { ReceiptCardData } from './slots.schema.js';
import { cardWords, markedPiece, spokenReveal, type Reveal } from './spoken-marks.js';

/** Lines the excerpt may take before it is too long for the card. */
const EXCERPT_LINES = 8;

function weighted(ctx: FrameContext, weight: number): ThemeFont {
  return { family: bodyFont(ctx.theme).family, weight };
}

/** The excerpt in curly quotes, unless it already has them. */
export function quoted(excerpt: string): string {
  return /^["“]/u.test(excerpt) ? excerpt : `“${excerpt}”`;
}

/** "Source · date": the source bold, the date grey after it, or alone under it when too long. */
function metaPiece(ctx: FrameContext, column: Column, data: ReceiptCardData): Piece {
  const px = ctx.bodyPx;
  const line = { path: 'data.source', maxLines: 1, preferredPx: px, color: 'text' } as const;
  const source = linePiece(ctx, column, { ...line, text: data.source, font: weighted(ctx, 700) });
  if (data.date === undefined) return source;
  const used = estimateTextWidth(`${data.source} `, px);
  const fits = used + estimateTextWidth(`· ${data.date}`, px) <= column.width;
  const grey = textBlock(ctx, {
    text: fits ? `· ${data.date}` : data.date,
    path: 'data.date',
    ...{ x: fits ? column.x + used : column.x, y: 0 },
    maxWidth: fits ? column.width - used : column.width,
    ...{ preferredPx: px, font: weighted(ctx, 400), maxLines: 1, color: 'neutral' },
  });
  const below = fits ? 0 : source.height;
  return {
    height: Math.max(source.height, below + grey.height),
    place: (top) => [...source.place(top), ...textPiece(grey).place(top + below)],
  };
}

/** The quoted passage with a thin rule down its left side. */
function excerptPiece(ctx: FrameContext, column: Column, text: string): Piece {
  const rule = Math.max(2, Math.round(ctx.minTextPx * 0.05));
  const indent = rule + Math.round(ctx.minTextPx * 0.35);
  const block = textBlock(ctx, {
    text,
    path: 'data.excerpt',
    ...{ x: column.x + indent, y: 0, maxWidth: column.width - indent },
    ...{ preferredPx: ctx.bodyPx, font: weighted(ctx, 400), maxLines: EXCERPT_LINES },
    color: 'text',
  });
  const inset = Math.round(block.sizePx * 0.1);
  return {
    height: block.height,
    place: (top): DisplayItem[] => [
      {
        kind: 'rect',
        ...{ x: column.x, y: top + inset, width: rule, height: block.height - 2 * inset },
        ...{ fill: 'neutral', opacity: 0.7 },
      },
      ...textPiece(block).place(top),
    ],
  };
}

function quoteParts(ctx: FrameContext, column: Column, data: ReceiptCardData): CardParts {
  const text = data.text ?? '';
  const excerpt = quoted(data.excerpt ?? '');
  const headWords = cardWords(text);
  const reveal: Reveal = spokenReveal([...headWords, ...cardWords(excerpt)], ctx.motion);
  const quote = markedPiece(excerptPiece(ctx, column, excerpt), headWords.length, reveal);
  const meta = metaPiece(ctx, column, data);
  const post = data.kind === 'post';
  return {
    before: post ? [headerPiece(ctx, column, data.author)] : [meta],
    body: {
      text,
      font: weighted(ctx, 700),
      preferredPx: Math.round(ctx.bodyPx * 1.1),
      maxLines: 5,
    },
    after: post ? [quote, meta] : [quote],
    mark: (main) => markedPiece(main, 0, reveal),
  };
}

/**
 * A post or headline with a quoted excerpt, as a news receipt reads: "source · date", the
 * headline bold, the excerpt in quotes beside a thin rule; words the speaker reads get a marker
 * that follows them. The lead picture and the link stay off the card (the picture goes behind
 * it, the full link is in the receipt record), so the text keeps the 4% floor.
 */
export function quotePieces(ctx: FrameContext, column: Column, data: ReceiptCardData): Piece[] {
  return cardPieces(ctx, column, quoteParts(ctx, column, data));
}
