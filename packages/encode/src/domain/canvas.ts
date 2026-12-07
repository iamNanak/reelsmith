import { canvasSize, type Canvas, type CanvasSize } from '@reelsmith/schema';

/** The canvas when a request names none: the 9:16 reel every Phase 1 caller expects. */
export const DEFAULT_CANVAS: Canvas = '9:16';

/** Output pixel size of a canvas, always from schema's `canvasSize` (render uses the same). */
export function reelSize(canvas: Canvas | undefined): CanvasSize {
  return canvasSize(canvas ?? DEFAULT_CANVAS);
}

/** Bytes in one RGBA frame of this size (9:16: 1080×1920×4 = 8,294,400). */
export function rgbaFrameBytes(size: CanvasSize): number {
  return size.width * size.height * 4;
}
