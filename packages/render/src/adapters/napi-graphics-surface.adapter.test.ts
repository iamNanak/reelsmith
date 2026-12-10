import { describe, expect, it } from 'vitest';
import type { Size } from '../domain/geometry.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import { createNapiGraphicsSurface } from './napi-graphics-surface.adapter.js';

const SIZE: Size = { width: 8, height: 4 };

/** Grey footage whose alpha (the person mask) is 255 on the left half, 0 on the right. */
function footage(): RgbaFrame {
  const data = new Uint8Array(SIZE.width * SIZE.height * 4);
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % SIZE.width;
    data.set([128, 128, 128, x < SIZE.width / 2 ? 255 : 0], i);
  }
  return { ...SIZE, data };
}

/** A solid red layer over the whole surface. */
const red = {
  box: { x: 0, y: 0, width: SIZE.width, height: SIZE.height },
  data: new Uint8Array(SIZE.width * SIZE.height * 4)
    .fill(255)
    .map((v, i) => (i % 4 === 1 || i % 4 === 2 ? 0 : v)),
};

function pixel(bytes: Uint8Array, x: number, y: number): number[] {
  const at = (y * SIZE.width + x) * 4;
  return [...bytes.subarray(at, at + 4)];
}

describe('napi graphics surface', () => {
  it('leaves footage out: a frame with only footage reads fully transparent', () => {
    const surface = createNapiGraphicsSurface(SIZE);
    surface.drawFrame(footage());
    expect(surface.read().every((byte) => byte === 0)).toBe(true);
  });

  it('keeps a layer drawn in front, unpremultiplied with alpha', () => {
    const surface = createNapiGraphicsSurface(SIZE);
    surface.drawFrame(footage());
    surface.drawLayer(red);
    expect(pixel(surface.read(), 1, 1)).toEqual([255, 0, 0, 255]);
  });

  it('erases a layer behind the speaker where the person mask is', () => {
    const surface = createNapiGraphicsSurface(SIZE);
    surface.drawFrame(footage());
    surface.drawLayer(red);
    surface.drawMasked(footage());
    const bytes = surface.read();
    expect(pixel(bytes, 1, 1)[3]).toBe(0);
    expect(pixel(bytes, 6, 1)).toEqual([255, 0, 0, 255]);
  });

  it('starts each frame clear: the next footage removes the last frame graphics', () => {
    const surface = createNapiGraphicsSurface(SIZE);
    surface.drawLayer(red);
    surface.read();
    surface.drawFrame(footage());
    expect(pixel(surface.read(), 6, 1)).toEqual([0, 0, 0, 0]);
  });

  it('puts a flash wash under the graphics, where the footage would be', () => {
    const surface = createNapiGraphicsSurface(SIZE);
    surface.drawFrame(footage());
    const half = {
      ...red,
      box: { ...red.box, width: SIZE.width / 2 },
      data: red.data.slice(0, 64),
    };
    surface.drawLayer(half);
    surface.drawWash?.({ colour: [255, 255, 255], amount: 0.5 });
    const bytes = surface.read();
    expect(pixel(bytes, 1, 1)).toEqual([255, 0, 0, 255]);
    const [r, g, b, a] = pixel(bytes, 6, 1);
    expect([r, g, b]).toEqual([255, 255, 255]);
    expect(a).toBeGreaterThan(120);
    expect(a).toBeLessThan(135);
  });
});
