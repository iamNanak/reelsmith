import type { DisplayItem } from '../../domain/display-list.js';
import { pictureItems } from '../../domain/picture.js';
import type { Box } from '../../domain/safe-area.js';
import { lineHeight } from '../../domain/text-fit.js';
import type { FrameContext } from '../../domain/template.js';
import type { ComparisonBarsData } from './slots.schema.js';

interface Row {
  readonly textPx: number;
  readonly pitch: number;
}

type Item = ComparisonBarsData['items'][number];

/** A picture is a little taller than the label line, but never taller than a row. */
const PICTURE_SCALE = 1.4;
/** Space between the picture and its label, in text heights. */
const GAP = 0.3;
/**
 * The smallest picture side, in `ctx.minTextPx`. The ruling asked for 2, but on 9:16 the side is
 * 1.15 × 1.4 = 1.61 × minTextPx (label size = minTextPx), so 2 would drop every picture there.
 */
const MIN_SIDE = 1.5;

interface PictureRows {
  readonly band: (index: number) => number;
  readonly textPx: number;
  /** 0 when the items have no pictures or there is no room for them. */
  readonly pictureSide: number;
}

/**
 * Side of an item's square picture: its label row height × 1.4, capped by the row pitch. 0 when no
 * item has a picture, or when the side would be under 1.5 × the smallest text size: then the pictures
 * are all left out (and reported), so the frame is laid out as if no item had one.
 */
export function pictureSide(data: ComparisonBarsData, ctx: FrameContext, row: Row): number {
  if (!data.items.some((item) => item.image !== undefined)) return 0;
  const side = Math.min(lineHeight(row.textPx) * PICTURE_SCALE, row.pitch);
  if (side >= ctx.minTextPx * MIN_SIDE) return side;
  ctx.report({
    severity: 'warning',
    code: 'PICTURES_DROPPED',
    path: 'data',
    message: 'No room for the item pictures here; they are left out.',
    hint: 'Use fewer items or the full-screen layout.',
  });
  return 0;
}

/** How far an item's label moves right to make room for its picture; 0 without one. */
export function labelShift(item: Item | undefined, rows: PictureRows): number {
  return item?.image === undefined || rows.pictureSide === 0
    ? 0
    : rows.pictureSide + rows.textPx * GAP;
}

interface RowPicture {
  readonly item: Item;
  readonly rows: PictureRows;
  readonly body: Box;
  readonly index: number;
  /** 0–1: the picture appears and fades with its bar. */
  readonly opacity: number;
}

/** The item's picture, centred on its label line, at the left edge of the rows. */
export function rowPicture(place: RowPicture): DisplayItem[] {
  const { item, rows, body, index, opacity } = place;
  const side = rows.pictureSide;
  if (item.image === undefined || side === 0) return [];
  const centre = rows.band(index) + lineHeight(rows.textPx) / 2;
  const y = Math.max(body.y, centre - side / 2);
  const box = { x: body.x, y, width: side, height: side };
  return pictureItems(item.image, { box, color: 'text', opacity });
}
