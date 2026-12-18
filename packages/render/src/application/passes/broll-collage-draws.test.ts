import type { BrollItem } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeSurface } from '../../../test/fakes/fake-surface.js';
import { brollMotionAt } from '../../domain/broll-motion.js';
import { BROLL_STYLE_DEFAULTS } from '../../domain/broll-style.js';
import type { BrollTransition } from '../../domain/broll-style-types.js';
import { collageMotionAt, type CollageTile } from '../../domain/collage-layout.js';
import type { Rect } from '../../domain/geometry.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { ImageDraw, RgbaImage } from '../../ports/surface.port.js';
import type { BrollArt } from '../broll-art.js';
import type { PlacedBroll } from '../broll-place.js';
import { BrollPass, brollContextAt } from './broll-pass.js';

const SIZE = { width: 100, height: 200 };
const FRAME: RgbaFrame = { ...SIZE, data: new Uint8Array(SIZE.width * SIZE.height * 4) };
const fade = BROLL_STYLE_DEFAULTS.transitions.fade as BrollTransition;
const RED = { color: '#FF0000', widthPx: 2 };

const top: CollageTile = { box: { x: 5, y: 5, width: 90, height: 92 }, appearMs: 0 };
const bottom: CollageTile = { box: { x: 5, y: 103, width: 90, height: 92 }, appearMs: 400 };

function image(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8Array(width * height * 4).fill(200) };
}

const tall = image(400, 1200);
const wide = image(1600, 900);
const pictures = new Map<string, BrollArt>([
  ['c', { picture: { image: tall, hasAlpha: false } }],
  ['c#1', { picture: { image: wide, hasAlpha: false } }],
]);

function collage(holdMs?: number): PlacedBroll {
  const item: BrollItem = {
    id: 'c',
    path: '/pics/c.jpg',
    anchor: { startWord: 0, endWord: 1 },
    layout: 'collage',
    extraPaths: ['/pics/c1.jpg'],
  };
  const tiles = {
    sources: ['c', 'c#1'],
    cells: [top, bottom],
    ...(holdMs === undefined ? {} : { holdMs }),
  };
  return {
    item,
    index: 0,
    transitionId: 'fade',
    delayedByHook: false,
    startMs: 1000,
    endMs: 3000,
    entryMs: 200,
    exitMs: 200,
    entry: fade,
    layout: 'collage',
    box: { x: 0, y: 0, ...SIZE },
    mode: 'cover',
    backdrop: 'black',
    radiusPx: 3,
    border: RED,
    tiles,
  };
}

function drawAt(one: PlacedBroll, atMs: number): ImageDraw[] {
  const surface = createFakeSurface(SIZE);
  const draws: ImageDraw[] = [];
  surface.drawImage = (draw) => {
    draws.push(draw);
  };
  const pass = new BrollPass({ surface, placed: [one], art: pictures, layer: 'front' });
  pass.render(FRAME, { index: 0, atMs, view: undefined, marks: { drawnUnderSpeaker: false } });
  return draws;
}

function at(draws: readonly ImageDraw[], n: number): ImageDraw {
  const draw = draws[n];
  if (draw === undefined) throw new Error(`no draw ${String(n)}`);
  return draw;
}

function expectInside(inner: Rect, outer: Rect): void {
  expect(inner.x).toBeGreaterThanOrEqual(outer.x);
  expect(inner.y).toBeGreaterThanOrEqual(outer.y);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
}

describe('BrollPass collage', () => {
  it('draws black over the frame, then each picture cover-cropped into its own cell', () => {
    const draws = drawAt(collage(), 2000);
    expect(draws).toHaveLength(3);
    expect(at(draws, 0).dest).toEqual({ x: 0, y: 0, ...SIZE });
    for (const [n, cell] of [top.box, bottom.box].entries()) {
      const draw = at(draws, n + 1);
      expect(draw.clip).toEqual(cell);
      expectInside(draw.dest, cell);
      const src = draw.src ?? { x: 0, y: 0, width: 0, height: 1 };
      expect(src.width / src.height).toBeCloseTo(cell.width / cell.height, 5);
      expect(draw.radiusPx).toBe(3);
      expect(draw.border).toBeUndefined();
      expect(draw.opacity).toBe(1);
    }
    expect(at(draws, 1).image).toBe(tall);
    expect(at(draws, 2).image).toBe(wide);
  });

  it('grows a tile in from its centre and multiplies its opacity by the entry fade', () => {
    // 100 ms into a 200 ms fade: the first tile is 100 ms in, the second not yet shown.
    const draws = drawAt(collage(), 1100);
    expect(draws).toHaveLength(2);
    const tile = at(draws, 1);
    const fadeOpacity = brollMotionAt(collage(), 1100)?.opacity ?? 1;
    const tileOpacity = collageMotionAt(top, 100).opacity;
    expect(fadeOpacity).toBeLessThan(1);
    expect(tileOpacity).toBeLessThan(1);
    expect(tile.opacity).toBeCloseTo(tileOpacity * fadeOpacity, 6);
    expect(tile.dest.width).toBeLessThan(top.box.width);
    expect(tile.dest.x + tile.dest.width / 2).toBeCloseTo(top.box.x + top.box.width / 2);
  });

  it('outlines one tile at a time with holdMs, in the card frame colour', () => {
    // The last tile is in by 700 ms; tile 0 is outlined until 1500 ms, then tile 1.
    const early = drawAt(collage(800), 2000);
    expect(at(early, 1).border).toEqual(RED);
    expect(at(early, 2).border).toBeUndefined();
    const later = drawAt(collage(800), 2600);
    expect(at(later, 1).border).toBeUndefined();
    expect(at(later, 2).border).toEqual(RED);
  });

  it('covers the frame at rest, like full and sequence', () => {
    expect(brollContextAt([collage()], 2000)).toMatchObject({
      coversFrame: true,
      hidesBackCues: true,
    });
  });
});
