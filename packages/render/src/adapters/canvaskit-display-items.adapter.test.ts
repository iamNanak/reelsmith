import { createHash } from 'node:crypto';
import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { defaultTheme } from '../domain/visual-themes.js';
import type { DisplayListPainter, ImageSource } from '../ports/display-list-painter.port.js';
import type { RgbaRegion } from '../ports/surface.port.js';
import type { DisplayItem } from '../ports/visual-frames.port.js';
import { createCanvasKitPainter } from './canvaskit-painter.adapter.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

const SIZE = canvasSize('16:9');
const SOLID = { width: 4, height: 4, data: new Uint8Array(64).fill(255) };
const IMAGES: ImageSource = { image: (ref) => (ref === 'solid' ? SOLID : undefined) };

async function real(): Promise<DisplayListPainter> {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  return createCanvasKitPainter({ fonts: fonts.value, size: SIZE });
}

function paint(painter: DisplayListPainter, items: DisplayItem[]) {
  return painter.paintDisplayList({ list: { items }, theme: defaultTheme(), images: IMAGES });
}

function pixel(region: RgbaRegion | undefined, x: number, y: number): number[] {
  if (region === undefined) return [0, 0, 0, 0];
  const { box } = region;
  if (x < box.x || y < box.y || x >= box.x + box.width || y >= box.y + box.height)
    return [0, 0, 0, 0];
  const at = ((y - box.y) * box.width + (x - box.x)) * 4;
  return Array.from(region.data.subarray(at, at + 4));
}

function checksum(region: RgbaRegion | undefined): string {
  if (region === undefined) return 'none';
  const hash = createHash('sha256').update(JSON.stringify(region.box)).update(region.data);
  return hash.digest('hex');
}

const MAIN_CHECKSUM = '1c77e435688ed547a8c6129ca5d636d9300e2a7b5a649cbb0c547b9e1bff4289';

const PLAIN: DisplayItem[] = [
  { kind: 'rect', x: 100, y: 100, width: 200, height: 80, fill: 'accent', radius: 12 },
  { kind: 'rect', x: 400, y: 100, width: 100, height: 100, fill: '#336699ff', opacity: 0.6 },
  { kind: 'path', d: 'M 100 500 L 1100 520', stroke: { color: '#ffffffff', widthPx: 10 } },
  { kind: 'path', d: 'M 600 300 L 700 300 L 650 380 Z', fill: 'text' },
  { kind: 'image', ref: 'solid', x: 800, y: 100, width: 120, height: 90 },
];

const TEXT: DisplayItem = {
  kind: 'text',
  text: 'Plain 123',
  x: 640,
  y: 600,
  font: { family: 'Inter', weight: 700, sizePx: 48 },
  align: 'center',
  color: 'text',
};

const RECT = { kind: 'rect', x: 100, y: 100, width: 100, height: 50, fill: '#ff0000ff' } as const;
const PICTURE = { kind: 'image', ref: 'solid', x: 100, y: 100, width: 100, height: 100 } as const;

describe('canvaskit item effects', { timeout: 30_000 }, () => {
  it('paints items without the new fields exactly as main did', async () => {
    const region = paint(await real(), PLAIN).region;
    // Taken from the adapter before transform, radius and gradient existed. No text: glyph
    // rasterisation can differ per OS, so text is checked against itself below.
    expect(checksum(region)).toBe(MAIN_CHECKSUM);
  });

  it('draws text the same with a no-op transform as without one', async () => {
    const painter = await real();
    const plain = paint(painter, [TEXT]).region;
    const noop = paint(painter, [{ ...TEXT, transform: { scale: 1, originX: 0, originY: 0 } }]);
    expect(plain).toBeDefined();
    expect(checksum(noop.region)).toBe(checksum(plain));
  });

  it('scales a rect about its origin: bounds and pixels', async () => {
    const transform = { scale: 2, originX: 100, originY: 100 };
    const { region } = paint(await real(), [{ ...RECT, transform }]);
    // Drawn at 100..300 x 100..200, so well past the 100..200 x 100..150 it had.
    expect(pixel(region, 290, 190)).toEqual([255, 0, 0, 255]);
    expect(pixel(region, 310, 190)[3]).toBe(0);
    expect(region?.box.x).toBeLessThanOrEqual(100);
    expect((region?.box.x ?? 0) + (region?.box.width ?? 0)).toBeGreaterThanOrEqual(300);
  });

  it('moves a rect by dx and dy after scaling', async () => {
    const transform = { scale: 1, originX: 0, originY: 0, dx: 50, dy: 30 };
    const { region } = paint(await real(), [{ ...RECT, transform }]);
    expect(pixel(region, 160, 140)).toEqual([255, 0, 0, 255]);
    expect(pixel(region, 110, 110)[3]).toBe(0);
  });

  it('draws nothing at scale 0, and does not throw', async () => {
    const transform = { scale: 0, originX: 150, originY: 125 };
    expect(paint(await real(), [{ ...RECT, transform }]).region).toBeUndefined();
  });

  it('clips an image to rounded corners', async () => {
    const { region } = paint(await real(), [{ ...PICTURE, radius: 20 }]);
    expect(pixel(region, 101, 101)[3]).toBe(0);
    expect(pixel(region, 150, 150)).toEqual([255, 255, 255, 255]);
  });

  it('clamps a radius larger than half the short side', async () => {
    const { region } = paint(await real(), [{ ...PICTURE, radius: 5000 }]);
    expect(pixel(region, 101, 101)[3]).toBe(0);
    expect(pixel(region, 150, 150)[3]).toBe(255);
  });

  it('fills a rect with a gradient from left to right at angle 0', async () => {
    const gradient = { from: '#ff0000ff', to: '#0000ffff', angleDeg: 0 } as const;
    const { region } = paint(await real(), [{ ...RECT, fill: '#00ff00ff', gradient }]);
    const [lr = 0, lg = 0, lb = 0] = pixel(region, 103, 125);
    const [rr = 0, , rb = 0] = pixel(region, 197, 125);
    expect(lr).toBeGreaterThan(lb * 4);
    expect(rb).toBeGreaterThan(rr * 4);
    expect(lg).toBe(0);
  });

  it('draws a gradient rect under a transform', async () => {
    const gradient = { from: '#ff0000ff', to: '#0000ffff', angleDeg: 0 } as const;
    const transform = { scale: 2, originX: 100, originY: 100 };
    const { region } = paint(await real(), [{ ...RECT, fill: 'accent', gradient, transform }]);
    expect(pixel(region, 290, 190)[2] ?? 0).toBeGreaterThan(200);
  });

  it('joins stroke corners as miters by default and rounds them when asked', async () => {
    const corner = {
      kind: 'path',
      d: 'M 200 200 L 400 200 L 400 400',
      stroke: { color: '#ff0000ff', widthPx: 40 },
    } as const;
    const painter = await real();
    // The outer corner tip at (418, 182): inside a miter, 25 px from the joint, so outside a
    // round join of radius 20.
    expect(pixel(paint(painter, [corner]).region, 417, 183)[3]).toBe(255);
    const round = { ...corner, stroke: { ...corner.stroke, join: 'round' } } as const;
    expect(pixel(paint(painter, [round]).region, 417, 183)[3]).toBe(0);
    expect(pixel(paint(painter, [round]).region, 410, 190)[3]).toBe(255);
  });
});
