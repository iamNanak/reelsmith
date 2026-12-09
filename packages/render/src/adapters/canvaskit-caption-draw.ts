import type { Canvas } from 'canvaskit-wasm';
import type { Plate } from '../domain/caption-highlight.js';
import type { CaptionShadow } from '../domain/caption-paint.js';
import type { CkStage } from './canvaskit-runtime.adapter.js';

/**
 * What caption treatments draw around the text with CanvasKit: the fixed shadow presets and
 * the opaque rounded plates of the box treatment. The engine owns these numbers; styles only
 * pick a treatment kind.
 */

/** '#RRGGBB' or '#RRGGBBAA'. */
export function hexColor(stage: CkStage, hex: string) {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  const alpha = hex.length === 9 ? Number.parseInt(hex.slice(7), 16) / 255 : 1;
  return stage.ck.Color((value >> 16) & 255, (value >> 8) & 255, value & 255, alpha);
}

const SHADOWS = {
  soft: { alpha: 0.6, offset: [0, 4], blurRadius: 10 },
  strong: { alpha: 0.9, offset: [0, 6], blurRadius: 18 },
} as const;

/** The paragraph text-style shadows for one shadow kind; `none` has none. */
export function captionShadows(stage: CkStage, kind: CaptionShadow) {
  if (kind === 'none') return [];
  const { alpha, offset, blurRadius } = SHADOWS[kind];
  return [{ color: stage.ck.Color(0, 0, 0, alpha), offset: [...offset], blurRadius }];
}

/** Every plate, as a filled rounded rectangle, before any caption text is drawn. */
export function drawPlates(stage: CkStage, canvas: Canvas, plates: readonly Plate[]): void {
  const { ck } = stage;
  const paint = new ck.Paint();
  paint.setAntiAlias(true);
  for (const plate of plates) {
    const { x, y, width, height } = plate.rect;
    paint.setColor(hexColor(stage, plate.color));
    const rect = ck.XYWHRect(x, y, width, height);
    canvas.drawRRect(ck.RRectXY(rect, plate.radiusPx, plate.radiusPx), paint);
  }
  paint.delete();
}
