import { describe, expect, it } from 'vitest';
import type { Size } from '../domain/geometry.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { RgbaImage } from '../ports/surface.port.js';
import { createImageCache } from './napi-image-draw.js';
import { createNapiSurface } from './napi-surface.adapter.js';

const SIZE: Size = { width: 16, height: 12 };

function solid(size: Size, rgba: readonly number[]): RgbaImage {
  const data = new Uint8Array(size.width * size.height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { ...size, data };
}

const footage = (): RgbaFrame => solid(SIZE, [0, 255, 0, 255]);
const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];

describe('napi image draws: reuseKey', () => {
  const box = { x: 4, y: 3, width: 8, height: 6 };
  const centre = (bytes: Uint8Array) => {
    const i = (6 * SIZE.width + 8) * 4;
    return Array.from(bytes.subarray(i, i + 4));
  };

  for (const bands of [true, false]) {
    it(`reuseKey re-uploads into one canvas (bands ${String(bands)})`, () => {
      let uploads = 0;
      const surface = createNapiSurface(SIZE, { bands, onUpload: () => (uploads += 1) });
      const frames: RgbaImage[] = [solid(box, RED), solid(box, BLUE), solid(box, RED)];
      const seen = frames.map((image) => {
        surface.drawFrame(footage());
        surface.drawImage({ image, dest: box, opacity: 1, reuseKey: 'b1' });
        return centre(surface.read());
      });
      expect(seen).toEqual([RED, BLUE, RED]);
      expect(uploads).toBe(3);
    });
  }

  it('one canvas per key; the same image again is not re-uploaded', () => {
    let uploads = 0;
    const cache = createImageCache(() => (uploads += 1));
    const a = solid(box, RED);
    const b = solid(box, BLUE);
    const first = cache(a, 'b1');
    expect(cache(a, 'b1')).toBe(first);
    expect(cache(b, 'b1')).toBe(first);
    expect(uploads).toBe(2);
    expect(cache(a)).not.toBe(first);
  });

  it('release drops an image upload and the keyed canvas holding it', () => {
    let uploads = 0;
    const cache = createImageCache(() => (uploads += 1));
    const a = solid(box, RED);
    const keyed = cache(a, 'b1');
    const plain = cache(a);
    cache.release(a);
    expect(cache(a, 'b1')).not.toBe(keyed);
    expect(cache(a)).not.toBe(plain);
    expect(uploads).toBe(4);
  });

  it('the surface passes release on to its image uploads', () => {
    let uploads = 0;
    const surface = createNapiSurface(SIZE, { onUpload: () => (uploads += 1) });
    const image = solid(box, RED);
    const drawOnce = () => {
      surface.drawFrame(footage());
      surface.drawImage({ image, dest: box, opacity: 1, reuseKey: 'b1' });
      return centre(surface.read());
    };
    drawOnce();
    surface.release?.(image);
    expect(drawOnce()).toEqual(RED);
    expect(uploads).toBe(2);
  });
});
