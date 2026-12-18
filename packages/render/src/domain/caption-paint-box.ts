import type { Highlight, Treatment } from './caption-axes.js';
import { markedRows, markPad, type PageLines, type Plate } from './caption-plates.js';
import { lookPeak, poppedRows } from './caption-pop.js';
import { outlineBox } from './caption-shape-pills.js';
import { clampRect, unionRect, type Rect, type Size } from './geometry.js';

/** What a page's paint region depends on in the look. */
export interface BoxLook {
  readonly fontPx: number;
  readonly padPx: number;
  readonly safeBox: Rect;
  readonly frame: Size;
  readonly treatment: Treatment;
  readonly highlight: Highlight;
  readonly emphasisScale?: number;
}

/** What sits on the page: its main lines, and the translation block reserved below them. */
export interface BoxPage {
  readonly lines: PageLines;
  /** Height reserved under the main lines (translation gap and rows); 0 without one. */
  readonly belowPx: number;
  readonly plates: readonly Plate[];
}

/** Room for a look's grown glyphs (and their shadow pad) on every line of the page. */
function popReserve(look: BoxLook, page: PageLines): Rect[] {
  const rows = poppedRows(lookPeak(look), page);
  if (rows === undefined) return [];
  const { padPx, safeBox } = look;
  const y = rows.top - padPx;
  const height = rows.bottom + padPx - y;
  return [{ x: safeBox.x - padPx, y, width: safeBox.width + 2 * padPx, height }];
}

/** The rows a look's plates and pills may cover on this page, across the safe box. */
function markReserve(look: BoxLook, page: PageLines): Rect[] {
  const pad = markPad(look);
  const rows = pad === undefined ? undefined : markedRows(page, pad.padY);
  if (rows === undefined) return [];
  const { safeBox } = look;
  return [{ x: safeBox.x, y: rows.top, width: safeBox.width, height: rows.bottom - rows.top }];
}

/**
 * The region a caption page paints: the text band plus padPx all round, grown to hold every
 * plate and pill the look can draw on this page whatever word is lit (so the caption box never
 * depends on the highlight state), then cut to the frame. A shape counts by its outline. Pure.
 */
export function paintBox(look: BoxLook, page: BoxPage): Rect {
  const { lines } = page;
  const height = lines.count * lines.lineHeightPx + page.belowPx;
  const band = {
    x: look.safeBox.x - look.padPx,
    y: lines.top - look.padPx,
    width: look.safeBox.width + 2 * look.padPx,
    height: height + 2 * look.padPx,
  };
  const rects = [
    band,
    ...markReserve(look, lines),
    ...popReserve(look, lines),
    ...page.plates.map((plate) =>
      plate.outline === undefined ? plate.rect : outlineBox(plate.outline),
    ),
  ];
  return clampRect(unionRect(rects), look.frame);
}
