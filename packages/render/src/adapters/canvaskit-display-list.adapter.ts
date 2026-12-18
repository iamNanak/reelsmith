import type { TypefaceFontProvider } from 'canvaskit-wasm';
import { padAndClip, unionRect } from '../domain/alpha-bounds.js';
import type { Rect } from '../domain/geometry.js';
import type {
  DisplayListPainter,
  DisplayTextMeasurer,
  PaintedList,
} from '../ports/display-list-painter.port.js';
import {
  buildDrawable,
  type Drawable,
  type FontMatcher,
  type ItemContext,
  textParagraph,
  type TextFonts,
} from './canvaskit-display-items.adapter.js';
import { beginLayer, readRegion, type CkStage } from './canvaskit-runtime.adapter.js';

/**
 * Paints viz display lists with CanvasKit, the same engine and bundled fonts as captions, and
 * hands back only the bounding region of what was drawn (the tuned hybrid in 0006).
 */
const BOUNDS_PAD = 2;

function boundsOf(drawables: readonly Drawable[]): Rect | undefined {
  return drawables.reduce<Rect | undefined>((box, item) => unionRect(box, item.bounds), undefined);
}

const WHITE = [255, 255, 255, 255] as const;

/** Text widths from the very paragraph `paintDisplayList` would draw. */
function displayTextWidth(shaping: TextFonts): DisplayTextMeasurer['measureDisplayText'] {
  return (text, font) => {
    if (text.length === 0) return 0;
    const paragraph = textParagraph(shaping, { text, font, rgba: WHITE });
    const width = paragraph.getMaxIntrinsicWidth();
    paragraph.delete();
    return width;
  };
}

export function createCkDisplayListPainter(
  stage: CkStage,
  fonts: TypefaceFontProvider,
  match?: FontMatcher,
): DisplayListPainter & DisplayTextMeasurer {
  return {
    measureDisplayText: displayTextWidth({
      stage,
      fonts,
      ...(match === undefined ? {} : { match }),
    }),
    paintDisplayList({ list, theme, images }): PaintedList {
      const ctx: ItemContext = {
        ...{ stage, fonts, theme, images, missingImages: [] },
        ...(match === undefined ? {} : { match }),
      };
      const drawables = list.items.flatMap((item) => buildDrawable(ctx, item) ?? []);
      try {
        const bounds = boundsOf(drawables);
        const box = bounds === undefined ? undefined : padAndClip(bounds, BOUNDS_PAD, stage.size);
        if (box === undefined) return { region: undefined, missingImages: ctx.missingImages };
        const canvas = beginLayer(stage, box);
        drawables.forEach((item) => {
          item.draw(canvas);
        });
        canvas.restore();
        return {
          region: { box, data: readRegion(stage, canvas, box) },
          missingImages: ctx.missingImages,
        };
      } finally {
        drawables.forEach((item) => {
          item.dispose();
        });
      }
    },
  };
}
