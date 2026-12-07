import { canvasSize, CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { boxContains, contentBox, minTextPx, plateBox, safeBox } from './safe-area.js';

describe('safeBox', () => {
  it('keeps out of the bottom 20% and right 12% of a 9:16 frame', () => {
    const size = canvasSize('9:16');
    const safe = safeBox(size);
    expect(safe.y + safe.height).toBeLessThanOrEqual(size.height * 0.8);
    expect(safe.x + safe.width).toBeLessThanOrEqual(size.width * 0.88);
  });

  it.each(CanvasSchema.options)(
    'fits inside the %s frame and every layout fits inside it',
    (canvas) => {
      const size = canvasSize(canvas);
      const safe = safeBox(size);
      expect(boxContains({ x: 0, y: 0, ...size }, safe)).toBe(true);
      for (const layout of ['full-screen', 'lower-plate', 'behind-speaker'] as const) {
        expect(boxContains(safe, contentBox(layout, size))).toBe(true);
      }
    },
  );

  it('scales with the frame: 4% minimum text on every canvas', () => {
    expect(minTextPx(canvasSize('9:16'))).toBe(77);
    expect(minTextPx(canvasSize('16:9'))).toBe(44);
  });

  it('has a plate only in the lower-plate layout, at the bottom of the safe box', () => {
    const size = canvasSize('9:16');
    const plate = plateBox('lower-plate', size);
    const safe = safeBox(size);
    expect(plate && plate.y + plate.height).toBe(safe.y + safe.height);
    expect(plateBox('full-screen', size)).toBeUndefined();
  });
});
