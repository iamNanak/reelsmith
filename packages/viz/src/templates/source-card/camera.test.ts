import { describe, expect, it } from 'vitest';
import { cardBox, coverFor, fitZoom, toScreen } from './camera.js';
import { SourceCardSlots } from './slots.schema.js';

const card = { x: 0, y: 0, width: 1000, height: 1000 };

describe('source-card camera', () => {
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

  it('rejects 4 quotes', () => {
    const quotes = Array.from({ length: 4 }, () => ({ text: 'q' }));
    const result = SourceCardSlots.safeParse({ ...base, quotes });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain('a source card needs 1–3 quotes');
  });
});
