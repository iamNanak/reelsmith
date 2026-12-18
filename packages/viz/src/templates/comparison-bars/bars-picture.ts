import type { DisplayItem } from '../../domain/display-list.js';
import { pictureItems } from '../../domain/picture.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { fitText, lineHeight } from '../../domain/text-fit.js';
import type { ComparisonBarsData } from './slots.schema.js';

type Item = ComparisonBarsData['items'][number];

/** Space between the picture column and the labels and bars, in text heights. */
const GAP = 0.3;
/** The smallest picture side, in `ctx.minTextPx`; the margin keeps rounding from dropping them. */
const MIN_SIDE = 1.4;

interface BandSize {
  readonly textPx: number;
  readonly thickness: number;
  readonly pitch: number;
}

/**
 * Side of each item's square picture: the row's label line plus its bar, capped by the row pitch.
 * 0 when no item has a picture, when the side would be under 1.4 × the smallest text size, or when
 * a label that fits the full width would not fit beside the picture column: then every picture is
 * left out (and reported), so the frame is laid out as if no item had one.
 */
export function pictureSide(data: ComparisonBarsData, ctx: FrameContext, band: BandSize): number {
  if (!data.items.some((item) => item.image !== undefined)) return 0;
  const side = Math.min(lineHeight(band.textPx) + band.thickness, band.pitch);
  const narrowed = ctx.box.width - pictureColumn(side, band.textPx);
  if (side >= ctx.minTextPx * MIN_SIDE && !labelsSqueezed(data, ctx, narrowed)) return side;
  ctx.report({
    severity: 'warning',
    code: 'PICTURES_DROPPED',
    path: 'data',
    message: 'No room for the item pictures here; they are left out.',
    hint: 'Use full-screen, or fewer/shorter items, to keep the pictures.',
  });
  return 0;
}

/** True when some label fits the full width at the smallest text size but not `narrowed`. */
function labelsSqueezed(data: ComparisonBarsData, ctx: FrameContext, narrowed: number): boolean {
  const fits = (text: string, maxWidth: number): boolean =>
    fitText({ text, maxWidth, preferredPx: ctx.bodyPx, minPx: ctx.minTextPx, maxLines: 1 }).fits;
  return data.items.some((item) => fits(item.label, ctx.box.width) && !fits(item.label, narrowed));
}

/** Width of the picture column, gap included: every label and bar starts after it. */
export function pictureColumn(side: number, textPx: number): number {
  return side === 0 ? 0 : side + textPx * GAP;
}

interface RowPicture {
  readonly item: Item;
  readonly side: number;
  readonly body: Box;
  /** Top of the row's label line, and the height of its label line plus bar. */
  readonly band: { readonly y: number; readonly height: number };
  /** 0–1: the picture appears and fades with its bar. */
  readonly opacity: number;
}

/** The item's picture in the left column, vertically centred on its label-plus-bar band. */
export function rowPicture(place: RowPicture): DisplayItem[] {
  const { item, side, body, band, opacity } = place;
  if (item.image === undefined || side === 0) return [];
  const y = band.y + (band.height - side) / 2;
  const box = { x: body.x, y, width: side, height: side };
  return pictureItems(item.image, {
    box,
    color: 'text',
    opacity: Math.min(1, Math.max(0, opacity)),
  });
}
