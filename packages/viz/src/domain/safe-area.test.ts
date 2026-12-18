import { canvasSize, CanvasSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  boxContains,
  captionGapPx,
  contentBox,
  minTextPx,
  plateBox,
  safeBox,
  visualArea,
} from './safe-area.js';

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

  it('keeps the visual area clear of the captions, on the side with more room', () => {
    const size = canvasSize('9:16');
    const safe = safeBox(size);
    const gap = captionGapPx(size);
    const low = { x: 106, y: 1227, width: 868, height: 277 };
    expect(visualArea(size)).toEqual(safe);
    expect(visualArea(size, low)).toEqual({ ...safe, height: low.y - gap - safe.y });
    const high = { x: 106, y: 200, width: 868, height: 277 };
    const below = visualArea(size, high);
    expect(below.y).toBe(high.y + high.height + gap);
    expect(below.y + below.height).toBe(safe.y + safe.height);
    const aside = { x: 0, y: 1227, width: 50, height: 277 };
    expect(visualArea(size, aside)).toEqual(safe);
  });

  it('moves the plate above the captions without shrinking it', () => {
    const size = canvasSize('9:16');
    const captions = { x: 106, y: 1227, width: 868, height: 277 };
    const plate = plateBox('lower-plate', size, captions);
    const before = plateBox('lower-plate', size);
    expect(plate?.height).toBe(before?.height);
    expect(plate && plate.y + plate.height).toBe(captions.y - captionGapPx(size));
    expect(contentBox('behind-speaker', size, captions)).toEqual(
      contentBox('behind-speaker', size),
    );
  });

  it('has a plate only in the lower-plate layout, at the bottom of the safe box', () => {
    const size = canvasSize('9:16');
    const plate = plateBox('lower-plate', size);
    const safe = safeBox(size);
    expect(plate && plate.y + plate.height).toBe(safe.y + safe.height);
    expect(plateBox('full-screen', size)).toBeUndefined();
  });

  it('puts the top-card plate at the top of the visual area on wider frames', () => {
    const size = canvasSize('4:5');
    expect(plateBox('top-card', size)?.y).toBe(safeBox(size).y);
  });

  it('starts the 9:16 top-card plate at the app top-bar line (15%), as tall as a lower plate', () => {
    const size = canvasSize('9:16');
    const card = plateBox('top-card', size);
    expect(card?.y).toBe(Math.round(size.height * 0.15));
    expect(card?.height).toBe(plateBox('lower-plate', size)?.height);
    expect(contentBox('top-card', size).y).toBeGreaterThan(card?.y ?? 0);
  });

  it('moves the top-card plate below captions placed at the top', () => {
    const size = canvasSize('9:16');
    const captions = { x: 106, y: 120, width: 868, height: 277 };
    const card = plateBox('top-card', size, captions);
    expect(card && card.y).toBe(captions.y + captions.height + captionGapPx(size));
    expect(card?.height).toBe(plateBox('lower-plate', size)?.height);
  });
});
