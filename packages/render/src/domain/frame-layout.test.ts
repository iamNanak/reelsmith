import { canvasSize, CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { captionLookFor } from './caption-paint.js';
import { designSizeOf, frameLayout } from './frame-layout.js';
import { isInsideBox } from './geometry.js';

const DESIGN = canvasSize('9:16');

describe('frameLayout', () => {
  it('changes nothing on the design canvas', () => {
    const layout = frameLayout(DESIGN, DESIGN);
    expect(layout.designScale).toBe(1);
    expect(layout.designDest).toEqual({ x: 0, y: 0, width: 1080, height: 1920 });
    expect(layout.minTextPx).toBe(77);
  });

  it('fits the design safe box inside a 16:9 safe box, centred', () => {
    const layout = frameLayout(canvasSize('16:9'), DESIGN);
    // Design safe box 820×1536 into 1460×864: limited by height, 864 / 1536.
    expect(layout.designScale).toBeCloseTo(0.5625, 6);
    const placedSafe = {
      x: layout.designDest.x + 130 * layout.designScale,
      y: layout.designDest.y,
      width: 820 * layout.designScale,
      height: 1536 * layout.designScale,
    };
    expect(placedSafe.x + placedSafe.width / 2).toBeCloseTo(960, 0);
    expect(isInsideBox(placedSafe, { ...layout.safeBox, width: layout.safeBox.width + 1 })).toBe(
      true,
    );
  });

  it.each(CanvasSchema.options)(
    'keeps the placed design safe box inside the %s safe box',
    (canvas) => {
      const layout = frameLayout(canvasSize(canvas), DESIGN);
      const s = layout.designScale;
      const placed = {
        x: Math.floor(layout.designDest.x + 130 * s),
        y: Math.floor(layout.designDest.y),
        width: Math.floor(820 * s),
        height: Math.floor(1536 * s),
      };
      expect(isInsideBox(placed, layout.safeBox)).toBe(true);
    },
  );

  it('reads a template design size, with a fallback', () => {
    expect(designSizeOf({ w: 1080, h: 1350 }, DESIGN)).toEqual({ width: 1080, height: 1350 });
    expect(designSizeOf({ w: 'x' }, DESIGN)).toBe(DESIGN);
    expect(designSizeOf(undefined, DESIGN)).toBe(DESIGN);
  });
});

describe('captionLookFor', () => {
  it('is the Phase 1 look on 9:16', () => {
    const look = captionLookFor(frameLayout(DESIGN, DESIGN));
    expect(look).toMatchObject({ fontPx: 88, minFontPx: 77, bottomY: 1480, padPx: 24 });
    expect(look.safeBox).toEqual({ x: 130, y: 0, width: 820, height: 1536 });
  });

  it.each(CanvasSchema.options)('stays readable and inside the safe box on %s', (canvas) => {
    const size = canvasSize(canvas);
    const look = captionLookFor(frameLayout(size, DESIGN));
    expect(look.fontPx).toBeGreaterThanOrEqual(look.minFontPx);
    expect(look.minFontPx).toBe(Math.ceil(size.height * 0.04));
    expect(look.bottomY).toBeLessThanOrEqual(look.safeBox.y + look.safeBox.height);
    expect(look.safeBox.x + look.safeBox.width).toBeLessThanOrEqual(size.width);
  });
});
