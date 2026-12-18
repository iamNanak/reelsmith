import type { DisplayItem } from '../../domain/display-list.js';
import { pictureItems } from '../../domain/picture.js';
import type { Box } from '../../domain/safe-area.js';
import { lineHeight } from '../../domain/text-fit.js';
import type { RowsLayout } from './bars-layout.js';
import type { ComparisonBarsData } from './slots.schema.js';

type Item = ComparisonBarsData['items'][number];

/** A picture is a little taller than the label line, but never taller than a row. */
const PICTURE_SCALE = 1.4;
/** Space between the picture and its label, in text heights. */
const GAP = 0.3;

/** Side of an item's square picture: its label row height × 1.4, capped by the row pitch. */
export function pictureSide(rows: RowsLayout): number {
  return Math.min(lineHeight(rows.textPx) * PICTURE_SCALE, rows.pitch);
}

/** How far an item's label moves right to make room for its picture; 0 without one. */
export function labelShift(item: Item | undefined, rows: RowsLayout): number {
  return item?.image === undefined ? 0 : pictureSide(rows) + rows.textPx * GAP;
}

interface RowPicture {
  readonly item: Item;
  readonly rows: RowsLayout;
  readonly body: Box;
  readonly index: number;
  /** 0–1: the picture appears and fades with its bar. */
  readonly opacity: number;
}

/** The item's picture, centred on its label line, at the left edge of the rows. */
export function rowPicture(place: RowPicture): DisplayItem[] {
  const { item, rows, body, index, opacity } = place;
  if (item.image === undefined) return [];
  const side = pictureSide(rows);
  const centre = rows.band(index) + lineHeight(rows.textPx) / 2;
  const y = Math.max(body.y, centre - side / 2);
  const box = { x: body.x, y, width: side, height: side };
  return pictureItems(item.image, { box, color: 'text', opacity });
}
