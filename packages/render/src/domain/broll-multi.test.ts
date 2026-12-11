import { describe, expect, it } from 'vitest';
import { cellSourceAt, gridCells, sandwichCells, sandwichRows } from './broll-multi.js';

const frame = { width: 1080, height: 1920 };

describe('sandwichRows', () => {
  it('puts the band in the middle third without captions', () => {
    expect(sandwichRows(frame)).toEqual({ bandTop: 634, bandEnd: 1286 });
  });

  it('runs the lower seam through the caption middle when it sits low enough', () => {
    const caption = { x: 100, y: 1100, width: 880, height: 100 };
    expect(sandwichRows(frame, caption).bandEnd).toBe(1150);
  });

  it('keeps the thirds when the caption is high or very low', () => {
    expect(sandwichRows(frame, { x: 0, y: 300, width: 10, height: 100 }).bandEnd).toBe(1286);
    expect(sandwichRows(frame, { x: 0, y: 1700, width: 10, height: 100 }).bandEnd).toBe(1286);
  });
});

describe('sandwichCells', () => {
  it('fills above and below the band, full width', () => {
    expect(sandwichCells(frame, { bandTop: 634, bandEnd: 1286 })).toEqual([
      { x: 0, y: 0, width: 1080, height: 634 },
      { x: 0, y: 1286, width: 1080, height: 634 },
    ]);
  });
});

describe('gridCells', () => {
  it('splits 2×2 with a gutter and covers the frame edge to edge', () => {
    const cells = gridCells(frame, 4);
    expect(cells).toHaveLength(4);
    expect(cells[0]).toEqual({ x: 0, y: 0, width: 535, height: 955 });
    expect(cells[3]).toEqual({ x: 544, y: 964, width: 536, height: 956 });
  });

  it('stacks two full-width halves', () => {
    expect(gridCells(frame, 2)).toEqual([
      { x: 0, y: 0, width: 1080, height: 955 },
      { x: 0, y: 964, width: 1080, height: 956 },
    ]);
  });
});

describe('cellSourceAt', () => {
  const at = (cell: number, elapsedMs: number, sources = 6) =>
    cellSourceAt({ cell, cells: 4, sources, elapsedMs, swapMs: 250 });

  it('starts on the first shots and swaps them all each tick', () => {
    expect([0, 1, 2, 3].map((c) => at(c, 0))).toEqual([0, 1, 2, 3]);
    expect([0, 1, 2, 3].map((c) => at(c, 260))).toEqual([4, 5, 0, 1]);
  });

  it('never shows one shot twice at once', () => {
    for (let ms = 0; ms < 3000; ms += 50) {
      const shown = [0, 1, 2, 3].map((c) => at(c, ms, 5));
      expect(new Set(shown).size).toBe(4);
    }
  });

  it('rotates when there are only as many shots as cells', () => {
    expect([0, 1, 2, 3].map((c) => at(c, 250, 4))).toEqual([1, 2, 3, 0]);
  });

  it('keeps each picture in its own cell without a swap time (the sandwich)', () => {
    expect(cellSourceAt({ cell: 1, cells: 2, sources: 2, elapsedMs: 5000 })).toBe(1);
  });
});
