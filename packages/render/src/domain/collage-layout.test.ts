import { describe, expect, it } from 'vitest';
import {
  activeTileAt,
  collageAppearMs,
  collageGrid,
  collageMotionAt,
  collageTiles,
  COLLAGE_MOTION_MS,
} from './collage-layout.js';

const tall = { x: 0, y: 0, width: 1080, height: 1500 };
const wide = { x: 0, y: 0, width: 1920, height: 900 };
const xywh = (rects: { x: number; y: number; width: number; height: number }[]) =>
  rects.map((r) => [r.x, r.y, r.width, r.height]);

describe('collageGrid', () => {
  it('stacks 2 or 3 tiles in one column on a tall area, 2×2 for 4', () => {
    expect(xywh(collageGrid(tall, 2, 22))).toEqual([
      [22, 22, 1036, 717],
      [22, 761, 1036, 717],
    ]);
    expect(xywh(collageGrid(tall, 3, 22))).toEqual([
      [22, 22, 1036, 470],
      [22, 514, 1036, 470],
      [22, 1006, 1036, 470],
    ]);
    expect(xywh(collageGrid(tall, 4, 22))).toEqual([
      [22, 22, 507, 717],
      [551, 22, 507, 717],
      [22, 761, 507, 717],
      [551, 761, 507, 717],
    ]);
  });

  it('lines 2 or 3 tiles up in one row on a wide area, 2×2 for 4', () => {
    expect(xywh(collageGrid(wide, 2, 38))).toEqual([
      [38, 38, 903, 824],
      [979, 38, 903, 824],
    ]);
    expect(xywh(collageGrid(wide, 3, 38))).toEqual([
      [38, 38, 589, 824],
      [665, 38, 589, 824],
      [1292, 38, 589, 824],
    ]);
    expect(xywh(collageGrid(wide, 4, 38))).toEqual([
      [38, 38, 903, 393],
      [979, 38, 903, 393],
      [38, 469, 903, 393],
      [979, 469, 903, 393],
    ]);
  });

  it('keeps every cell inside an offset area', () => {
    const area = { x: 10, y: 40, width: 1080, height: 1200 };
    for (const cell of collageGrid(area, 4, 22)) {
      expect(cell.x).toBeGreaterThanOrEqual(area.x);
      expect(cell.y).toBeGreaterThanOrEqual(area.y);
      expect(cell.x + cell.width).toBeLessThanOrEqual(area.x + area.width);
      expect(cell.y + cell.height).toBeLessThanOrEqual(area.y + area.height);
    }
  });
});

describe('collageTiles', () => {
  it('staggers the tiles over 40% of the window, at most 400 ms apart', () => {
    expect(
      collageTiles({ area: tall, count: 4, windowMs: 2000, gapPx: 22 }).map((t) => t.appearMs),
    ).toEqual([0, 267, 533, 800]);
    expect(
      collageTiles({ area: tall, count: 2, windowMs: 10_000, gapPx: 22 }).map((t) => t.appearMs),
    ).toEqual([0, 400]);
  });
});

describe('collageAppearMs', () => {
  it('gives the tiles appear times without a grid, as collageTiles does', () => {
    expect(collageAppearMs(4, 2000)).toEqual([0, 267, 533, 800]);
    expect(collageAppearMs(2, 10_000)).toEqual([0, 400]);
    expect(collageAppearMs(3, 2000)).toEqual(
      collageTiles({ area: tall, count: 3, windowMs: 2000, gapPx: 22 }).map((t) => t.appearMs),
    );
  });
});

describe('collageMotionAt', () => {
  const tile = { box: tall, appearMs: 500 };

  it('fades and grows a tile in over 300 ms, never past 1', () => {
    expect(collageMotionAt(tile, 0)).toEqual({ opacity: 0, scale: 0.9 });
    expect(collageMotionAt(tile, 500 + COLLAGE_MOTION_MS)).toEqual({ opacity: 1, scale: 1 });
    const mid = collageMotionAt(tile, 650);
    expect(mid.opacity).toBeGreaterThan(0.5);
    for (let t = 0; t < 2000; t += 7) {
      const m = collageMotionAt(tile, t);
      expect(m.opacity).toBeLessThanOrEqual(1);
      expect(m.scale).toBeLessThanOrEqual(1);
      expect(m.scale).toBeGreaterThanOrEqual(0.9);
    }
  });
});

describe('activeTileAt', () => {
  const tiles = collageTiles({ area: tall, count: 4, windowMs: 2000, gapPx: 22 });

  it('has no outline without holdMs', () => {
    expect(activeTileAt(tiles, undefined, 5000)).toBeUndefined();
  });

  it('steps the outline from tile to tile once the last one is in', () => {
    // The last tile appears at 800 ms and is in by 1100 ms.
    expect(activeTileAt(tiles, 800, 1099)).toBeUndefined();
    expect(activeTileAt(tiles, 800, 1100)).toBe(0);
    expect(activeTileAt(tiles, 800, 1900)).toBe(1);
    expect(activeTileAt(tiles, 800, 3500)).toBe(3);
    expect(activeTileAt(tiles, 800, 4300)).toBe(0);
  });
});
