import { z } from 'zod';

/** Output aspect ratios supported in v1.0. */
export const CanvasSchema = z.enum(['9:16', '16:9', '1:1', '4:5', '4:3']);

export type Canvas = z.infer<typeof CanvasSchema>;

export interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

const CANVAS_SIZES: Readonly<Record<Canvas, CanvasSize>> = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '4:3': { width: 1440, height: 1080 },
};

/** Output pixel size for a canvas. Render and encode both use this, so they always agree. */
export function canvasSize(canvas: Canvas): CanvasSize {
  return CANVAS_SIZES[canvas];
}
