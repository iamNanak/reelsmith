import { describe, expect, it } from 'vitest';
import { cardBox, coverFor, decodedSize, fitZoom, toScreen } from './camera.js';
import { SourceCardSlots } from './slots.schema.js';

const card = { x: 0, y: 0, width: 1000, height: 1000 };

describe('source-card camera', () => {
  it('decodedSize mirrors render: 2160 long side up to 2:1, else 1080 short side, 16384 cap', () => {
    expect(decodedSize({ width: 1000, height: 800 })).toEqual({ width: 1000, height: 800 });
    expect(decodedSize({ width: 4000, height: 3000 })).toEqual({ width: 2160, height: 1620 });
    const tall = decodedSize({ width: 1290, height: 12_000 });
    expect(tall.width).toBe(1080);
    expect(Math.abs(tall.height - 10_047)).toBeLessThanOrEqual(1);
    expect(decodedSize({ width: 1000, height: 40_000 })).toEqual({ width: 410, height: 16_384 });
  });

  it('coverFor centres the focus', () => {
    const image = { width: 2000, height: 4000 };
    const focus = { x: 0.5, y: 0.5 };
    const cover = coverFor({ card, image }, focus, 1);
    const at = toScreen({ card, image }, cover, {
      x: focus.x * image.width,
      y: focus.y * image.height,
    });
    expect(at.x).toBeCloseTo(500, 0);
    expect(at.y).toBeCloseTo(500, 0);
  });

  it('coverFor clamps at the top edge', () => {
    const cover = coverFor({ card, image: { width: 2000, height: 4000 } }, { x: 0.5, y: 0 }, 2);
    expect(cover.y).toBe(0);
  });

  it('coverFor never zooms out past the cover crop', () => {
    const cover = coverFor({ card, image: { width: 2000, height: 4000 } }, { x: 0.5, y: 0.5 }, 0.5);
    expect(cover.zoom).toBe(1);
  });

  it('fitZoom fills 90% of the width', () => {
    const image = { width: 1000, height: 1000 };
    expect(fitZoom(card, image, { x: 0, y: 0, width: 0.45, height: 0.1 })).toBeCloseTo(2, 5);
    expect(fitZoom(card, image, { x: 0, y: 0, width: 0.1, height: 0.1 })).toBe(3);
  });

  it('cardBox keeps a landscape page whole', () => {
    const area = { x: 0, y: 100, width: 1080, height: 1700 };
    const box = cardBox(area, { width: 1440, height: 900 });
    expect(box.height).toBeCloseTo(675, 5);
    expect(box.width).toBe(1080);
    expect(box.y).toBeCloseTo(100 + (1700 - 675) / 2, 5);
  });

  it('cardBox caps a tall page', () => {
    const area = { x: 0, y: 0, width: 1080, height: 1700 };
    expect(cardBox(area, { width: 1290, height: 12000 }).height).toBeCloseTo(1360, 5);
  });
});

describe('SourceCardSlots', () => {
  const base = { image: '/tmp/page.png', quotes: [{ text: 'hello' }] };

  it('accepts a minimal card', () => {
    expect(SourceCardSlots.safeParse(base).success).toBe(true);
  });

  it('rejects a box that leaves the screenshot', () => {
    const boxes = [{ x: 0.8, y: 0, width: 0.3, height: 0.1 }];
    const result = SourceCardSlots.safeParse({ ...base, quotes: [{ text: 'hi', boxes }] });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain(
      'a box must stay inside the screenshot (x + width ≤ 1, y + height ≤ 1)',
    );
  });

  it('accepts a box that ends at the edge despite float rounding', () => {
    const boxes = [{ x: 0.7, y: 0.9, width: 0.3000000001, height: 0.1 }];
    expect(SourceCardSlots.safeParse({ ...base, quotes: [{ text: 'hi', boxes }] }).success).toBe(
      true,
    );
  });

  it('rejects a box with no width or height', () => {
    for (const box of [
      { x: 0.1, y: 0.1, width: 0, height: 0.1 },
      { x: 0.1, y: 0.1, width: 0.1, height: 0 },
    ]) {
      const quotes = [{ text: 'hi', boxes: [box] }];
      expect(SourceCardSlots.safeParse({ ...base, quotes }).success).toBe(false);
    }
  });

  it('rejects 4 quotes', () => {
    const quotes = Array.from({ length: 4 }, () => ({ text: 'q' }));
    const result = SourceCardSlots.safeParse({ ...base, quotes });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain('a source card needs 1–3 quotes');
  });
});
