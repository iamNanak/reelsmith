import type { CaptionLayout } from './caption-layout.js';
import {
  captionPaintAt,
  captionTextArea,
  pageRows,
  type CaptionLook,
  type CaptionMoment,
} from './caption-paint.js';
import { unionRect, type Rect } from './geometry.js';

/**
 * The laid-out line holding transcript word `at.word`, in frame pixels: the line's text row
 * (its first run's left edge, its laid-out width, one line pitch tall) grown to cover the
 * plates and pills drawn on that line at `at.moment`, so whatever sits beside it clears what is
 * drawn. Undefined when no line on the page holds the word.
 */
export function captionLineBox(
  layout: CaptionLayout,
  look: CaptionLook,
  at: { readonly moment: CaptionMoment; readonly word: number },
): Rect | undefined {
  const { moment, word } = at;
  // A word split over lines ends on the last one: the emoji follows its real end.
  const index = layout.lines.findLastIndex((line) =>
    line.pieces.some((piece) => piece.unit.words.includes(word)),
  );
  const line = layout.lines[index];
  const first = line?.pieces[0];
  if (line === undefined || first === undefined) return undefined;
  const { top, lineHeightPx } = pageRows(layout, look);
  const y = top + index * lineHeightPx;
  const x = Math.round(captionTextArea(look).x + first.x);
  const row = { x, y, width: Math.round(line.width), height: lineHeightPx };
  // A plate belongs to the line its middle sits on (box plates can reach into the next row).
  const onLine = captionPaintAt(layout, look, moment)
    .plates.map((plate) => plate.rect)
    .filter((rect) => {
      const middle = rect.y + rect.height / 2;
      return middle >= y && middle < y + lineHeightPx;
    });
  return unionRect([row, ...onLine]);
}
