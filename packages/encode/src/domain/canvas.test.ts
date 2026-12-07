import { CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CANVAS, reelSize, rgbaFrameBytes } from './canvas.js';
import { coverFit } from './cover-fit.js';

const EXPECTED = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '4:3': { width: 1440, height: 1080 },
} as const;

describe('reelSize', () => {
  it('defaults to 9:16 at 1080×1920', () => {
    expect(DEFAULT_CANVAS).toBe('9:16');
    expect(reelSize(undefined)).toEqual({ width: 1080, height: 1920 });
  });

  it.each(CanvasSchema.options)('takes %s from schema canvasSize', (canvas) => {
    expect(reelSize(canvas)).toEqual(EXPECTED[canvas]);
  });

  it.each(CanvasSchema.options)('%s: RGBA frame bytes and an even cover fit', (canvas) => {
    const size = reelSize(canvas);
    expect(rgbaFrameBytes(size)).toBe(size.width * size.height * 4);
    const fit = coverFit({ width: 1080, height: 1920 }, size);
    expect(fit.scaleWidth % 2).toBe(0);
    expect(fit.scaleHeight % 2).toBe(0);
    expect(fit.scaleWidth - fit.cropX).toBeGreaterThanOrEqual(size.width);
    expect(fit.scaleHeight - fit.cropY).toBeGreaterThanOrEqual(size.height);
  });

  it('keeps the 9:16 frame at 8,294,400 bytes', () => {
    expect(rgbaFrameBytes(reelSize('9:16'))).toBe(8_294_400);
  });
});
