import { ok } from '@reelsmith/schema';
import type { Size } from '../../src/domain/geometry.js';
import type { DecodedPicture, ImageDecoder } from '../../src/ports/image-decoder.port.js';
import type { RgbaImage } from '../../src/ports/surface.port.js';

export interface FakeImageDecoder extends ImageDecoder {
  readonly decodes: { path: string; maxSize: Size }[];
  readonly backdrops: { size: Size; blurPx: number; darken: number }[];
}

function solid(size: Size): RgbaImage {
  return { ...size, data: new Uint8Array(size.width * size.height * 4).fill(255) };
}

/** Records every call; a picture is `sizes[path]` (default 100×100) shrunk to fit maxSize. */
export function createFakeImageDecoder(sizes: Record<string, Size> = {}): FakeImageDecoder {
  const decodes: FakeImageDecoder['decodes'] = [];
  const backdrops: FakeImageDecoder['backdrops'] = [];
  return {
    decodes,
    backdrops,
    decode: ({ path, maxSize }) => {
      decodes.push({ path, maxSize });
      const own = sizes[path] ?? { width: 100, height: 100 };
      const scale = Math.min(1, maxSize.width / own.width, maxSize.height / own.height);
      const picture: DecodedPicture = {
        image: solid({
          width: Math.max(1, Math.round(own.width * scale)),
          height: Math.max(1, Math.round(own.height * scale)),
        }),
        hasAlpha: false,
      };
      return Promise.resolve(ok(picture));
    },
    blurredBackdrop: ({ size, blurPx, darken }) => {
      backdrops.push({ size, blurPx, darken });
      return Promise.resolve(ok(solid(size)));
    },
  };
}
