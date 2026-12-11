import type { Canvas, Paint, Paragraph } from 'canvaskit-wasm';
import { resolveColor } from '../domain/display-color.js';
import type { DisplayText, Theme } from '../ports/visual-frames.port.js';
import type { CkStage } from './canvaskit-runtime.adapter.js';

/** Highlight boxes behind a text line, measured on the shaped paragraph. */
export interface HighlightBoxes {
  draw(canvas: Canvas, at: { x: number; y: number }): void;
  dispose(): void;
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly paint: Paint;
}

/** Room a marker box keeps around its glyphs, as a share of the font size. */
const PAD_X = 0.12;
const INSET_Y = 0.06;

/** x of the left edge of char `index` (UTF-16), interpolated inside a char for a fraction. */
function edgeAt(ck: CkStage['ck'], paragraph: Paragraph, index: number): number {
  const whole = Math.floor(index);
  const leftOf = (i: number): number => {
    if (i <= 0) return 0;
    const rects = paragraph.getRectsForRange(
      0,
      i,
      ck.RectHeightStyle.Tight,
      ck.RectWidthStyle.Tight,
    );
    return Math.max(0, ...rects.map((r) => r.rect[2] ?? 0));
  };
  const left = leftOf(whole);
  const part = index - whole;
  return part <= 0 ? left : left + part * (leftOf(whole + 1) - left);
}

function makeBoxes(
  stage: CkStage,
  item: DisplayText & { theme: Theme; paragraph: Paragraph },
): Box[] {
  const { ck } = stage;
  const end = item.text.length;
  return (item.highlights ?? []).flatMap((h) => {
    const from = Math.max(0, Math.min(end, h.from));
    const to = Math.max(from, Math.min(end, h.to));
    const rgba = resolveColor(h.fill, item.theme.colors, item.opacity);
    if (to <= from || rgba === undefined) return [];
    const paint = new ck.Paint();
    paint.setAntiAlias(true);
    paint.setColor(ck.Color(rgba[0], rgba[1], rgba[2], rgba[3] / 255));
    const left = edgeAt(ck, item.paragraph, from);
    return [{ left, right: edgeAt(ck, item.paragraph, to), paint }];
  });
}

/** The line's highlight boxes, or undefined when it has none to draw. */
export function textHighlights(
  stage: CkStage,
  item: DisplayText & { theme: Theme; paragraph: Paragraph },
): HighlightBoxes | undefined {
  const boxes = makeBoxes(stage, item);
  if (boxes.length === 0) return undefined;
  const { ck } = stage;
  const size = item.font.sizePx;
  const height = item.paragraph.getHeight();
  return {
    draw: (canvas, at) => {
      for (const box of boxes) {
        const rect = ck.XYWHRect(
          at.x + box.left - size * PAD_X,
          at.y + size * INSET_Y,
          box.right - box.left + 2 * size * PAD_X,
          height - 2 * size * INSET_Y,
        );
        canvas.drawRRect(ck.RRectXY(rect, size * 0.1, size * 0.1), box.paint);
      }
    },
    dispose: () => {
      for (const box of boxes) box.paint.delete();
    },
  };
}
