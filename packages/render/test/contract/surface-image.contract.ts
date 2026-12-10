import { expect, it } from 'vitest';
import type { Size } from '../../src/domain/geometry.js';
import type { RgbaImage } from '../../src/ports/display-list-painter.port.js';
import type { RgbaFrame } from '../../src/ports/frame.port.js';
import type { Surface } from '../../src/ports/surface.port.js';

/** The Surface contract's drawImage cases (B-roll pictures, 0014). */

const SIZE: Size = { width: 16, height: 8 };
/** Premultiplied storage may round one step differently from exact maths. */
const TOLERANCE = 2;
const BLUE = [0, 0, 200, 255];
const RED = [255, 0, 0, 255];

function blueFrame(): RgbaFrame {
  const data = new Uint8Array(SIZE.width * SIZE.height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(BLUE, i);
  return { ...SIZE, data };
}

/** An image of `size` whose pixel colour comes from `colour(x, y)`. */
function image(size: Size, colour: (x: number, y: number) => readonly number[]): RgbaImage {
  const data = new Uint8Array(size.width * size.height * 4);
  for (let y = 0; y < size.height; y += 1) {
    for (let x = 0; x < size.width; x += 1) data.set(colour(x, y), (y * size.width + x) * 4);
  }
  return { ...size, data };
}

const solid = (rgba: readonly number[]) => image({ width: 2, height: 2 }, () => rgba);

function pixelAt(surface: Surface, x: number, y: number): number[] {
  const at = (y * SIZE.width + x) * 4;
  return Array.from(surface.read().subarray(at, at + 4));
}

function expectNear(actual: number[], expected: number[]): void {
  actual.forEach((value, i) => {
    expect(Math.abs(value - (expected[i] ?? 0))).toBeLessThanOrEqual(TOLERANCE);
  });
}

function placementCases(create: (size: Size) => Surface) {
  it('drawImage: solid 2×2 image scaled to a 8×4 dest covers exactly that rect', () => {
    const surface = create(SIZE);
    surface.drawFrame(blueFrame());
    surface.drawImage({ image: solid(RED), dest: { x: 4, y: 2, width: 8, height: 4 }, opacity: 1 });
    expect(pixelAt(surface, 4, 2)).toEqual(RED);
    expect(pixelAt(surface, 11, 5)).toEqual(RED);
    for (const [x, y] of [
      [3, 2],
      [12, 5],
      [4, 1],
      [11, 6],
    ] as const) {
      expect(pixelAt(surface, x, y)).toEqual(BLUE);
    }
  });

  it('src picks the right quadrant of a 4-colour image', () => {
    const surface = create(SIZE);
    surface.clear();
    const colours = [RED, [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 0, 255]];
    // 2×2 quadrants of 4×4 pixels; the top-right one is green.
    const quads = image({ width: 8, height: 8 }, (x, y) => colours[(y >> 2) * 2 + (x >> 2)] ?? []);
    const src = { x: 4, y: 0, width: 4, height: 4 };
    surface.drawImage({ image: quads, src, dest: { x: 0, y: 0, ...SIZE }, opacity: 1 });
    // Only the centre is pinned: near the src edge the filter may read the image's pixels just
    // past it (the canvas spec allows that; for a cropped photo they are its own neighbours).
    expect(pixelAt(surface, 8, 4)).toEqual([0, 255, 0, 255]);
  });

  it('clip keeps pixels outside the clip untouched', () => {
    const surface = create(SIZE);
    surface.drawFrame(blueFrame());
    const clip = { x: 2, y: 2, width: 4, height: 3 };
    surface.drawImage({ image: solid(RED), dest: { x: 0, y: 0, ...SIZE }, opacity: 1, clip });
    expect(pixelAt(surface, 2, 2)).toEqual(RED);
    expect(pixelAt(surface, 5, 4)).toEqual(RED);
    expect(pixelAt(surface, 1, 2)).toEqual(BLUE);
    expect(pixelAt(surface, 6, 4)).toEqual(BLUE);
    expect(pixelAt(surface, 5, 5)).toEqual(BLUE);
  });
}

function blendCases(create: (size: Size) => Surface) {
  it('opacity 0.5 over black gives half the colour (±2)', () => {
    const surface = create(SIZE);
    surface.clear();
    const dest = { x: 0, y: 0, ...SIZE };
    surface.drawImage({ image: solid([200, 100, 50, 255]), dest, opacity: 0.5 });
    expectNear(pixelAt(surface, 7, 3), [100, 50, 25, 255]);
  });

  it('alpha 0 pixels leave the footage visible', () => {
    const surface = create(SIZE);
    surface.drawFrame(blueFrame());
    // Drawn 1:1 at whole pixels: left half opaque red, right half alpha 0.
    const half = image({ width: 8, height: 4 }, (x) => (x < 4 ? RED : [9, 9, 9, 0]));
    surface.drawImage({ image: half, dest: { x: 2, y: 2, width: 8, height: 4 }, opacity: 1 });
    expect(pixelAt(surface, 3, 3)).toEqual(RED);
    expect(pixelAt(surface, 8, 3)).toEqual(BLUE);
  });
}

function cornerCases(create: (size: Size) => Surface) {
  it('radiusPx leaves the corner pixel untouched (napi only)', () => {
    const surface = create(SIZE);
    surface.drawFrame(blueFrame());
    const dest = { x: 0, y: 0, ...SIZE };
    surface.drawImage({ image: solid(RED), dest, opacity: 1, radiusPx: 4 });
    expect(pixelAt(surface, 0, 0)).toEqual(BLUE);
    expect(pixelAt(surface, 15, 7)).toEqual(BLUE);
    expect(pixelAt(surface, 8, 4)).toEqual(RED);
  });
}

/** `roundsCorners`: the surface rounds image corners (napi); the fake draws them square. */
export function imageCases(create: (size: Size) => Surface, roundsCorners: boolean) {
  placementCases(create);
  blendCases(create);
  if (roundsCorners) cornerCases(create);
}
