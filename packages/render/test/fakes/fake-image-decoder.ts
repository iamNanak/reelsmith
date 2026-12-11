import { ok } from '@reelsmith/schema';
import type { Size } from '../../src/domain/geometry.js';
import type { DecodedPicture, ImageDecoder } from '../../src/ports/image-decoder.port.js';
import type { RgbaImage } from '../../src/ports/surface.port.js';

export interface FakeImageDecoder extends ImageDecoder {
  readonly decodes: { path: string; maxSize: Size }[];
  readonly backdrops: { size: Size; blurPx: number; darken: number }[];
}

type Rgba = readonly [number, number, number, number];

const WHITE: Rgba = [255, 255, 255, 255];

function solid(size: Size, rgba: Rgba = WHITE): RgbaImage {
  const data = new Uint8Array(size.width * size.height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { ...size, data };
}

/** The backdrop of a solid picture: its first pixel darkened, opaque (a blur keeps a solid). */
function darkened(image: RgbaImage, darken: number): Rgba {
  const keep = (i: number) => Math.round((image.data[i] ?? 0) * (1 - darken));
  return [keep(0), keep(1), keep(2), 255];
}

export interface FakeDecoderOptions {
  /** Every picture is this solid colour (alpha under 255: hasAlpha); white by default. */
  readonly colour?: Rgba;
  /** A colour per path, over `colour`: tells pictures apart in multi-picture layouts. */
  readonly colours?: Readonly<Record<string, Rgba>>;
}

/**
 * Records every call; a picture is `sizes[path]` (default 100×100) shrunk to fit maxSize. With
 * a colour, the backdrop is that colour darkened; without one it stays plain white.
 */
export function createFakeImageDecoder(
  sizes: Record<string, Size> = {},
  options: FakeDecoderOptions = {},
): FakeImageDecoder {
  const { colour } = options;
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
        image: solid(
          {
            width: Math.max(1, Math.round(own.width * scale)),
            height: Math.max(1, Math.round(own.height * scale)),
          },
          options.colours?.[path] ?? colour,
        ),
        hasAlpha: colour !== undefined && colour[3] < 255,
      };
      return Promise.resolve(ok(picture));
    },
    blurredBackdrop: ({ image, size, blurPx, darken }) => {
      backdrops.push({ size, blurPx, darken });
      const fill = colour === undefined ? WHITE : darkened(image, darken);
      return Promise.resolve(ok(solid(size, fill)));
    },
  };
}
