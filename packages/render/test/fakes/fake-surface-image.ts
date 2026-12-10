import type { Rect, Size } from '../../src/domain/geometry.js';
import type { ImageDraw } from '../../src/ports/surface.port.js';
import { blendPixel, type Source } from './fake-blend.js';

/**
 * The fake's drawImage: nearest-pixel sampling with the same blend maths as its layers. Corners
 * stay square (radiusPx is ignored) and the border is a plain rectangle inside `dest`.
 */

/** '#rrggbb' or '#rrggbbaa' as RGBA bytes (enough for the tests' borders). */
function hexColour(colour: string): number[] {
  const hex = colour.replace('#', '');
  const byte = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return [byte(0), byte(2), byte(4), hex.length >= 8 ? byte(6) : 255];
}

/** Whole pixels whose centre lies in `rect`. */
function covers(rect: Rect, x: number, y: number): boolean {
  const [cx, cy] = [x + 0.5, y + 0.5];
  return cx >= rect.x && cx < rect.x + rect.width && cy >= rect.y && cy < rect.y + rect.height;
}

/** The image pixel under surface pixel (x, y), nearest neighbour. */
function sampleAt(draw: ImageDraw, x: number, y: number): number {
  const { image, dest } = draw;
  const src = draw.src ?? { x: 0, y: 0, width: image.width, height: image.height };
  const u = src.x + ((x + 0.5 - dest.x) / dest.width) * src.width;
  const v = src.y + ((y + 0.5 - dest.y) / dest.height) * src.height;
  const sx = Math.min(src.x + src.width - 1, Math.max(src.x, Math.floor(u)));
  const sy = Math.min(src.y + src.height - 1, Math.max(src.y, Math.floor(v)));
  return (sy * image.width + sx) * 4;
}

/** The rect inside the border, or `dest` itself without one. */
function innerRect(draw: ImageDraw): Rect {
  const { dest } = draw;
  const width = draw.border?.widthPx ?? 0;
  return {
    x: dest.x + width,
    y: dest.y + width,
    width: dest.width - 2 * width,
    height: dest.height - 2 * width,
  };
}

/** What lands on surface pixel (x, y), or undefined outside dest or the clip. */
function sourceAt(draw: ImageDraw, x: number, y: number): Source | undefined {
  const { dest, clip, border, opacity } = draw;
  if (!covers(dest, x, y) || (clip !== undefined && !covers(clip, x, y))) return undefined;
  if (border !== undefined && border.widthPx > 0 && !covers(innerRect(draw), x, y)) {
    return { data: hexColour(border.color), at: 0, opacity };
  }
  return { data: draw.image.data, at: sampleAt(draw, x, y), opacity };
}

interface FakeTarget {
  readonly pixels: Uint8Array;
  readonly size: Size;
  readonly calls: string[];
}

export function imageDrawer(target: FakeTarget): (draw: ImageDraw) => void {
  const { pixels, size, calls } = target;
  return (draw) => {
    calls.push('image');
    for (let y = 0; y < size.height; y += 1) {
      for (let x = 0; x < size.width; x += 1) {
        const source = sourceAt(draw, x, y);
        if (source !== undefined) blendPixel(pixels, (y * size.width + x) * 4, source);
      }
    }
  };
}
