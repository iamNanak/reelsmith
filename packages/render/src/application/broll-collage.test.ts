import { describe, expect, it } from 'vitest';
import { collageTiles } from '../domain/collage-layout.js';
import { collageArt, type CollageTiles } from './broll-collage.js';

const area = { x: 0, y: 0, width: 1080, height: 1500 };

function tiles(count: 2 | 4, windowMs: number): CollageTiles {
  const keys = ['v', 'v#1', 'v#2', 'v#3'].slice(0, count);
  return { sources: keys, cells: collageTiles({ area, count, windowMs, gapPx: 22 }) };
}

describe('collageArt', () => {
  it("starts tile k's range at the item start + its appear time, ending with the item", () => {
    const range = { startMs: 5000, endMs: 7400 };
    const wanted = collageArt({}, tiles(4, 2000), range);
    expect(wanted.map((w) => w.id)).toEqual(['v', 'v#1', 'v#2', 'v#3']);
    expect(wanted.map((w) => w.range.startMs - 5000)).toEqual([0, 267, 533, 800]);
    expect(wanted.every((w) => w.range.endMs === 7400)).toBe(true);
  });

  it('decodes every tile at its own cell size, cover, with the item trim and focus', () => {
    const one = tiles(2, 2000);
    const focus = { x: 0.2, y: 0.7 };
    const wanted = collageArt({ trimStartMs: 1200, focus }, one, { startMs: 0, endMs: 2000 });
    for (const [k, want] of wanted.entries()) {
      const box = one.cells[k]?.box;
      expect(want.box).toEqual({ width: box?.width, height: box?.height });
      expect(want).toMatchObject({ mode: 'cover', trimStartMs: 1200, focus });
    }
  });

  it('leaves trimStartMs and focus out when the item has none', () => {
    const [want] = collageArt({}, tiles(2, 2000), { startMs: 0, endMs: 2000 });
    expect(want).not.toHaveProperty('trimStartMs');
    expect(want).not.toHaveProperty('focus');
  });
});
