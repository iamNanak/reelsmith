import { describe, expect, it } from 'vitest';
import type { Size } from '../../src/domain/geometry.js';
import type { RgbaFrame } from '../../src/ports/frame.port.js';
import type { RgbaRegion, Surface } from '../../src/ports/surface.port.js';
import { imageCases } from './surface-image.contract.js';

const SIZE: Size = { width: 16, height: 8 };
/** Premultiplied storage may round one step differently from exact maths. */
const TOLERANCE = 2;

function frame(rgba: readonly [number, number, number, number]): RgbaFrame {
  const data = new Uint8Array(SIZE.width * SIZE.height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width: SIZE.width, height: SIZE.height, data };
}

function region(box: RgbaRegion['box'], rgba: readonly number[]): RgbaRegion {
  const data = new Uint8Array(box.width * box.height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { box, data };
}

function pixelAt(surface: Surface, x: number, y: number): number[] {
  const out = surface.read();
  const at = (y * SIZE.width + x) * 4;
  return Array.from(out.subarray(at, at + 4));
}

function expectNear(actual: number[], expected: number[]): void {
  actual.forEach((value, i) => {
    expect(Math.abs(value - (expected[i] ?? 0))).toBeLessThanOrEqual(TOLERANCE);
  });
}

interface ContractOptions {
  /**
   * The surface blends a frame's own pixels over its opaque copy without changing a byte
   * (default true). Only builds that do may use the speed paths that rely on it; the napi
   * adapter passes its probe's answer, which napi-blend-probe.test pins per platform.
   */
  readonly exactSelfBlend?: boolean;
  /** The surface rounds image corners (napi); the fake draws them square. */
  readonly roundsCorners?: boolean;
}

function drawingCases(create: (size: Size) => Surface, options: ContractOptions) {
  it('clears to opaque black', () => {
    const surface = create(SIZE);
    surface.clear();
    expect(pixelAt(surface, 3, 3)).toEqual([0, 0, 0, 255]);
  });

  it('draws the footage opaque, keeping colour under a transparent mask (0006 point 3)', () => {
    const surface = create(SIZE);
    surface.drawFrame(frame([200, 100, 50, 0]));
    expect(pixelAt(surface, 0, 0)).toEqual([200, 100, 50, 255]);
  });

  it('blends the masked speaker by its alpha', () => {
    const surface = create(SIZE);
    surface.drawFrame(frame([0, 0, 200, 255]));
    surface.drawMasked(frame([200, 0, 0, 0]));
    expect(pixelAt(surface, 1, 1)).toEqual([0, 0, 200, 255]);
    surface.drawMasked(frame([200, 0, 0, 128]));
    expectNear(pixelAt(surface, 1, 1), [100, 0, 100, 255]);
    surface.drawMasked(frame([10, 20, 30, 255]));
    expect(pixelAt(surface, 1, 1)).toEqual([10, 20, 30, 255]);
  });

  const exact = options.exactSelfBlend ?? true;
  it.runIf(exact)(
    'changes no byte drawing a masked frame over its own footage with no view',
    () => {
      // Every channel value at every alpha: the speaker pass may skip this redraw as a no-op.
      const size = { width: 256, height: 256 };
      const data = new Uint8Array(size.width * size.height * 4);
      for (let i = 0; i < data.length; i += 4) {
        const [value, alpha] = [(i / 4) % 256, Math.floor(i / 4 / 256)];
        data.set([value, 255 - value, (value * 7) % 256, alpha], i);
      }
      const footage = { ...size, data };
      const surface = create(size);
      surface.drawFrame(footage);
      const before = surface.read();
      surface.drawMasked(footage);
      expect(surface.read()).toEqual(before);
    },
  );
}

/** Every byte varies, alpha included, at an odd size, so a skipped or shifted row shows. */
function noise(size: Size, seed: number): RgbaFrame {
  const data = new Uint8Array(size.width * size.height * 4);
  for (let i = 0; i < data.length; i += 1) data[i] = (i * 151 + seed * 97 + (i >> 7)) % 256;
  return { ...size, data };
}

function opaque(data: Uint8Array): Uint8Array {
  const out = data.slice();
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return out;
}

function historyCases(create: (size: Size) => Surface) {
  const size = { width: 37, height: 23 };

  it('reads footage alone as the exact frame bytes with alpha 255', () => {
    const surface = create(size);
    const footage = noise(size, 1);
    surface.drawFrame(footage);
    expect(Buffer.compare(surface.read(), opaque(footage.data))).toBe(0);
  });

  it('never shows a layer drawn on one frame on the next', () => {
    const surface = create(size);
    surface.drawFrame(noise(size, 2));
    surface.drawLayer(region({ x: 3, y: 4, width: 9, height: 5 }, [255, 255, 255, 255]));
    surface.read();
    const next = noise(size, 3);
    surface.drawFrame(next);
    expect(Buffer.compare(surface.read(), opaque(next.data))).toBe(0);
  });

  it('continues from a read when drawing goes on without new footage', () => {
    const surface = create(SIZE);
    surface.drawFrame(frame([0, 0, 200, 255]));
    surface.drawLayer(region({ x: 0, y: 0, width: 2, height: 2 }, [255, 0, 0, 255]));
    surface.read();
    surface.drawLayer(region({ x: 4, y: 4, width: 2, height: 2 }, [0, 255, 0, 255]));
    expect(pixelAt(surface, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(surface, 5, 5)).toEqual([0, 255, 0, 255]);
    expect(pixelAt(surface, 9, 1)).toEqual([0, 0, 200, 255]);
  });

  it('throws on a layer at a fractional position (a bug, never a resample)', () => {
    const surface = create(SIZE);
    expect(() => {
      surface.drawLayer(region({ x: 0.5, y: 0, width: 2, height: 1 }, [0, 0, 0, 0]));
    }).toThrow();
    expect(() => {
      surface.drawLayer(region({ x: 0, y: 1.25, width: 2, height: 1 }, [0, 0, 0, 0]));
    }).toThrow();
  });
}

function readCases(create: (size: Size) => Surface) {
  it('reads the whole frame into a new buffer each time, which later drawing never changes', () => {
    const surface = create(SIZE);
    surface.drawFrame(frame([1, 2, 3, 255]));
    const first = surface.read();
    surface.drawFrame(frame([9, 8, 7, 255]));
    const second = surface.read();
    expect(first).toBeInstanceOf(Uint8Array);
    expect(first.length).toBe(SIZE.width * SIZE.height * 4);
    expect(first.buffer).not.toBe(second.buffer);
    expect(Array.from(first.subarray(0, 4))).toEqual([1, 2, 3, 255]);
    expect(Array.from(second.subarray(0, 4))).toEqual([9, 8, 7, 255]);
  });

  it('reads twice with no drawing between as equal bytes in different buffers', () => {
    const surface = create(SIZE);
    surface.drawFrame(frame([1, 2, 3, 255]));
    surface.drawLayer(region({ x: 1, y: 1, width: 3, height: 3 }, [90, 80, 70, 128]));
    const first = surface.read();
    const second = surface.read();
    expect(second.buffer).not.toBe(first.buffer);
    expect(Buffer.compare(first, second)).toBe(0);
  });
}

function layerCases(create: (size: Size) => Surface) {
  it('blends a layer only inside its box', () => {
    const surface = create(SIZE);
    surface.clear();
    surface.drawLayer(region({ x: 4, y: 2, width: 3, height: 2 }, [255, 255, 255, 255]));
    expect(pixelAt(surface, 4, 2)).toEqual([255, 255, 255, 255]);
    expect(pixelAt(surface, 6, 3)).toEqual([255, 255, 255, 255]);
    expect(pixelAt(surface, 7, 3)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(surface, 4, 4)).toEqual([0, 0, 0, 255]);
  });

  it('redraws a reused region object, and a new region with the same box, correctly', () => {
    const surface = create(SIZE);
    const box = { x: 0, y: 0, width: 2, height: 2 };
    const red = region(box, [255, 0, 0, 255]);
    surface.clear();
    surface.drawLayer(red);
    surface.clear();
    surface.drawLayer(red);
    expect(pixelAt(surface, 1, 1)).toEqual([255, 0, 0, 255]);
    surface.drawLayer(region(box, [0, 255, 0, 255]));
    expect(pixelAt(surface, 1, 1)).toEqual([0, 255, 0, 255]);
  });

  it('throws on a frame or region of the wrong size (a bug)', () => {
    const surface = create(SIZE);
    const wrong = { width: 8, height: 8, data: new Uint8Array(8 * 8 * 4) };
    expect(() => {
      surface.drawFrame(wrong);
    }).toThrow();
    expect(() => {
      surface.drawMasked(wrong);
    }).toThrow();
    expect(() => {
      surface.drawLayer(region({ x: 15, y: 0, width: 2, height: 1 }, [0, 0, 0, 0]));
    }).toThrow();
  });
}

/** Left half red, right half blue; alpha 255 on the left, 0 on the right. */
function halves(): RgbaFrame {
  const data = new Uint8Array(SIZE.width * SIZE.height * 4);
  for (let i = 0; i < data.length; i += 4) {
    const left = (i / 4) % SIZE.width < SIZE.width / 2;
    data.set(left ? [255, 0, 0, 255] : [0, 0, 255, 0], i);
  }
  return { width: SIZE.width, height: SIZE.height, data };
}

/** Red (x < 4) and green (x ≥ 12) opaque; blue between, alpha 0. */
function stripes(): RgbaFrame {
  const data = new Uint8Array(SIZE.width * SIZE.height * 4);
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % SIZE.width;
    if (x < 4) data.set([255, 0, 0, 255], i);
    else data.set(x >= 12 ? [0, 255, 0, 255] : [0, 0, 255, 0], i);
  }
  return { width: SIZE.width, height: SIZE.height, data };
}

function cameraCases(create: (size: Size) => Surface) {
  it('draws only the camera view, scaled to fill the surface', () => {
    const surface = create(SIZE);
    surface.drawFrame(halves(), { x: 8, y: 0, width: 8, height: 8 });
    expect(pixelAt(surface, 1, 1)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(surface, 14, 6)).toEqual([0, 0, 255, 255]);
    surface.drawFrame(halves(), { x: 0, y: 0, width: 8, height: 4 });
    expect(pixelAt(surface, 13, 6)).toEqual([255, 0, 0, 255]);
  });

  it('moves the masked cut-out with the same view', () => {
    const surface = create(SIZE);
    surface.drawFrame(frame([0, 255, 0, 255]));
    surface.drawMasked(halves(), { x: 0, y: 0, width: 8, height: 4 });
    // The view holds only the masked (red) half, so it now covers the whole surface.
    expect(pixelAt(surface, 13, 6)).toEqual([255, 0, 0, 255]);
    surface.drawFrame(frame([0, 255, 0, 255]));
    surface.drawMasked(halves(), { x: 8, y: 0, width: 8, height: 8 });
    expect(pixelAt(surface, 2, 2)).toEqual([0, 255, 0, 255]);
  });

  it('lands a clipped view only inside its clip, the frame as it is around it', () => {
    const surface = create(SIZE);
    // Zoom 2 from frame x 4: surface x → frame 4 + x / 2, but only inside the left half.
    const view = { x: 4, y: 0, width: 8, height: 4, clip: { x: 0, y: 0, width: 8, height: 8 } };
    surface.drawFrame(stripes(), view);
    expect(pixelAt(surface, 1, 6)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(surface, 14, 2)).toEqual([0, 255, 0, 255]);
  });

  it('moves the masked cut-out inside the clip only, unscaled around it', () => {
    const surface = create(SIZE);
    surface.clear();
    const view = { x: 4, y: 0, width: 8, height: 4, clip: { x: 0, y: 0, width: 8, height: 8 } };
    surface.drawMasked(stripes(), view);
    expect(pixelAt(surface, 1, 2)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(surface, 14, 2)).toEqual([0, 255, 0, 255]);
  });
}

/** Rows coloured by y (red = y × 20), alpha 0, so a band's source rows are recognisable. */
function rows(): RgbaFrame {
  const data = new Uint8Array(SIZE.width * SIZE.height * 4);
  for (let i = 0; i < data.length; i += 4)
    data.set([Math.floor(i / 4 / SIZE.width) * 20, 9, 9, 0], i);
  return { width: SIZE.width, height: SIZE.height, data };
}

function bandCases(create: (size: Size) => Surface) {
  it('copies a band of footage rows, opaque and unscaled, leaving the rest alone', () => {
    const surface = create(SIZE);
    surface.clear();
    surface.drawFrameBand(rows(), { srcY: 1, destY: 4, height: 4 });
    expect(pixelAt(surface, 0, 3)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(surface, 5, 4)).toEqual([20, 9, 9, 255]);
    expect(pixelAt(surface, 15, 7)).toEqual([80, 9, 9, 255]);
  });

  it('throws on a band outside the frame or the surface (a bug)', () => {
    const surface = create(SIZE);
    expect(() => {
      surface.drawFrameBand(rows(), { srcY: 6, destY: 0, height: 4 });
    }).toThrow();
    expect(() => {
      surface.drawFrameBand(rows(), { srcY: 0, destY: 6, height: 4 });
    }).toThrow();
  });
}

export function surfaceContract(
  name: string,
  create: (size: Size) => Surface,
  options: ContractOptions = {},
) {
  describe(`Surface contract: ${name}`, () => {
    drawingCases(create, options);
    layerCases(create);
    cameraCases(create);
    bandCases(create);
    readCases(create);
    historyCases(create);
    imageCases(create, options.roundsCorners === true);
  });
}
