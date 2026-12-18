import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { fakePaintDisplayList } from '../../test/fakes/fake-display-list.js';
import { defaultTheme } from '../domain/visual-themes.js';
import type { DisplayListPainter, ImageSource } from '../ports/display-list-painter.port.js';
import type { RgbaRegion } from '../ports/surface.port.js';
import type { DisplayItem, DisplayRect } from '../ports/visual-frames.port.js';
import { createCanvasKitPainter } from './canvaskit-painter.adapter.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

const SIZE = canvasSize('16:9');
const NO_IMAGES: ImageSource = { image: () => undefined };
const DOT = { width: 2, height: 2, data: new Uint8Array(16).fill(255) };
const IMAGES: ImageSource = { image: (ref: string) => (ref === 'dot' ? DOT : undefined) };

async function real(): Promise<DisplayListPainter> {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  return createCanvasKitPainter({ fonts: fonts.value, size: SIZE });
}

const fake = (): Promise<DisplayListPainter> =>
  Promise.resolve({ paintDisplayList: (paint) => fakePaintDisplayList(paint, SIZE) });

function paint(painter: DisplayListPainter, items: DisplayItem[], images = NO_IMAGES) {
  return painter.paintDisplayList({ list: { items }, theme: defaultTheme(), images });
}

function ink(region: RgbaRegion | undefined): number {
  let sum = 0;
  for (let i = 3; i < (region?.data.length ?? 0); i += 4) sum += region?.data[i] ?? 0;
  return sum;
}

function pixel(region: RgbaRegion | undefined, x: number, y: number): number[] {
  if (region === undefined) return [];
  const at = ((y - region.box.y) * region.box.width + (x - region.box.x)) * 4;
  return Array.from(region.data.subarray(at, at + 4));
}

/** First and last x of pure yellow on row y (-1 when none). */
function yellowSpan(region: RgbaRegion | undefined, y: number): { first: number; last: number } {
  const box = region?.box ?? { x: 0, width: 0 };
  let first = -1;
  let last = -1;
  for (let x = box.x; x < box.x + box.width; x += 1) {
    if (pixel(region, x, y).join() !== '255,255,0,255') continue;
    if (first < 0) first = x;
    last = x;
  }
  return { first, last };
}

function span(region: RgbaRegion | undefined): { start: number; end: number } {
  if (region === undefined) throw new Error('expected a region');
  return { start: region.box.x, end: region.box.x + region.box.width };
}

const RECT: DisplayRect = { kind: 'rect', x: 100, y: 100, width: 200, height: 80, fill: 'accent' };
const LINE: DisplayItem = {
  kind: 'path',
  d: 'M 100 500 L 1100 500',
  stroke: { color: '#FFFFFFFF', widthPx: 10 },
};

function contract(name: string, create: () => Promise<DisplayListPainter>) {
  describe(`DisplayListPainter contract: ${name}`, { timeout: 30_000 }, () => {
    it('paints a rect in its theme colour, only around what it drew', async () => {
      const { region } = paint(await create(), [RECT]);
      expect(region?.box.width).toBeLessThan(260);
      expect(pixel(region, 200, 140)).toEqual([255, 214, 0, 255]);
    });

    it('multiplies opacity into alpha', async () => {
      const { region } = paint(await create(), [{ ...RECT, opacity: 0.5 }]);
      expect(pixel(region, 200, 140)[3]).toBeGreaterThanOrEqual(126);
      expect(pixel(region, 200, 140)[3]).toBeLessThanOrEqual(129);
    });

    it('draws nothing for an empty list or an unknown colour', async () => {
      const painter = await create();
      expect(paint(painter, []).region).toBeUndefined();
      expect(paint(painter, [{ ...RECT, fill: 'shiny' as 'accent' }]).region).toBeUndefined();
    });

    it('reports image refs it cannot find, and draws known ones', async () => {
      const painter = await create();
      const image: DisplayItem = { kind: 'image', ref: 'nope', x: 0, y: 0, width: 10, height: 10 };
      expect(paint(painter, [image]).missingImages).toEqual(['nope']);
      const known = paint(painter, [{ ...image, ref: 'dot' }], IMAGES);
      expect(known.missingImages).toEqual([]);
      expect(ink(known.region)).toBeGreaterThan(0);
    });
  });
}

contract('fake', fake);
contract('canvaskit', real);

describe('canvaskit display lists', { timeout: 30_000 }, () => {
  it('trims a path to part of its length', async () => {
    const painter = await real();
    const full = paint(painter, [LINE]).region;
    const half = paint(painter, [{ ...LINE, trim: { start: 0, end: 0.5 } }]).region;
    expect(half?.box.width).toBeLessThan((full?.box.width ?? 0) * 0.6);
    expect(paint(painter, [{ ...LINE, trim: { start: 0.5, end: 0.5 } }]).region).toBeUndefined();
  });

  it('shapes text with bundled fonts, aligned about x, the same bytes every time', async () => {
    const painter = await real();
    const text = (align: 'left' | 'center' | 'right'): DisplayItem => ({
      kind: 'text',
      text: '₹1,00,000 बहुत',
      x: 960,
      y: 300,
      font: { family: 'Inter', weight: 800, sizePx: 64 },
      align,
      color: 'text',
    });
    const left = span(paint(painter, [text('left')]).region);
    const center = span(paint(painter, [text('center')]).region);
    const right = span(paint(painter, [text('right')]).region);
    expect(left.start).toBeGreaterThanOrEqual(956);
    expect(right.end).toBeLessThanOrEqual(964);
    expect(Math.abs((center.start + center.end) / 2 - 960)).toBeLessThan(4);
    const again = paint(painter, [text('center')]).region;
    expect(again?.data).toEqual(paint(painter, [text('center')]).region?.data);
  });

  it('draws a highlight box behind just the marked chars, growing with a fractional end', async () => {
    const painter = await real();
    const line: DisplayItem = {
      kind: 'text',
      text: 'earned just 1.41 million yuan',
      x: 100,
      y: 300,
      font: { family: 'Inter', weight: 400, sizePx: 64 },
      align: 'left',
      color: '#00000000',
    };
    const yellowAt = (to: number) => {
      const marked = { ...line, highlights: [{ from: 12, to, fill: '#ffff00ff' as const }] };
      return yellowSpan(paint(painter, [marked]).region, 330);
    };
    const whole = yellowAt(16);
    const half = yellowAt(14);
    const growing = yellowAt(15.5);
    // "earned just " is about 12 chars of a 64 px font: the box starts well right of x.
    expect(whole.first).toBeGreaterThan(300);
    expect(half.first).toBe(whole.first);
    expect(half.last).toBeLessThan(whole.last);
    expect(growing.last).toBeGreaterThan(half.last);
    expect(growing.last).toBeLessThan(whole.last);
    expect(yellowAt(12).last).toBe(-1);
  });

  it('fills an image box with a cover crop, placed by x', async () => {
    const painter = await real();
    // 8x2: the left half red, the right half blue.
    const data = new Uint8Array(8 * 2 * 4);
    for (let i = 0; i < 16; i += 1)
      data.set(i % 8 < 4 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);
    const images: ImageSource = { image: () => ({ width: 8, height: 2, data }) };
    const box = { kind: 'image', ref: 'stripes', x: 100, y: 100, width: 40, height: 40 } as const;
    const tint = (x: number) => {
      const region = paint(painter, [{ ...box, cover: { zoom: 1, x, y: 0.5 } }], images).region;
      const px = region?.data ?? new Uint8Array();
      let red = 0;
      let blue = 0;
      for (let i = 0; i < px.length; i += 4) {
        red += px[i] ?? 0;
        blue += px[i + 2] ?? 0;
      }
      return { red, blue };
    };
    const left = tint(0);
    const right = tint(1);
    expect(left.red).toBeGreaterThan(left.blue * 20);
    expect(right.blue).toBeGreaterThan(right.red * 20);
  });

  it('draws a contained picture whole, centred, without stretching', async () => {
    const painter = await real();
    const data = new Uint8Array(20 * 10 * 4);
    for (let i = 0; i < 200; i += 1) data.set([255, 0, 0, 255], i * 4);
    const images: ImageSource = { image: () => ({ width: 20, height: 10, data }) };
    const box = { kind: 'image', ref: 'red', x: 100, y: 100, width: 40, height: 40 } as const;
    const { region } = paint(painter, [{ ...box, fit: 'contain' }], images);
    expect(pixel(region, 120, 109)[3]).toBe(0);
    expect(pixel(region, 120, 110)).toEqual([255, 0, 0, 255]);
    expect(pixel(region, 120, 129)).toEqual([255, 0, 0, 255]);
    expect(pixel(region, 120, 130)[3]).toBe(0);
    // Without fit the same picture is stretched over every row of the box.
    const stretched = paint(painter, [box], images).region;
    expect(pixel(stretched, 120, 105)[3]).toBe(255);
  });
});
