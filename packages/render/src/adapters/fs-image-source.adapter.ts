import { readFileSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { createCanvas, Image } from '@napi-rs/canvas';
import type { ImageSource, RgbaImage } from '../ports/display-list-painter.port.js';

export interface FsImageSourceOptions {
  /** Longest side kept after decoding; bigger pictures are scaled down once. */
  readonly maxSide?: number;
  /** Files bigger than this are not read at all. */
  readonly maxBytes?: number;
  /** Decoded pictures kept in memory, most recently used first. */
  readonly maxCached?: number;
}

const IMAGE_FILE = /\.(?:jpe?g|png|webp)$/iu;
const DEFAULTS = { maxSide: 2160, maxBytes: 40 * 1024 * 1024, maxCached: 8 };

function decode(path: string, options: typeof DEFAULTS): RgbaImage | undefined {
  if (!isAbsolute(path) || !IMAGE_FILE.test(path)) return undefined;
  try {
    if (statSync(path).size > options.maxBytes) return undefined;
    const picture = new Image();
    picture.src = readFileSync(path);
    if (picture.width === 0 || picture.height === 0) return undefined;
    const scale = Math.min(1, options.maxSide / Math.max(picture.width, picture.height));
    const width = Math.max(1, Math.round(picture.width * scale));
    const height = Math.max(1, Math.round(picture.height * scale));
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    return { width, height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
  } catch {
    // Unreadable or not a picture: render reports the ref as missing and skips it.
    return undefined;
  }
}

/**
 * Pictures that display lists name by absolute path (JPEG, PNG, WebP), decoded synchronously
 * with Skia on first use and kept in a small cache. Anything else is unknown (undefined).
 */
export function createFsImageSource(options: FsImageSourceOptions = {}): ImageSource {
  const settings = { ...DEFAULTS, ...options };
  const cache = new Map<string, RgbaImage | undefined>();
  return {
    image(ref) {
      if (cache.has(ref)) {
        const hit = cache.get(ref);
        cache.delete(ref);
        cache.set(ref, hit);
        return hit;
      }
      const decoded = decode(ref, settings);
      cache.set(ref, decoded);
      const oldest = cache.keys().next().value;
      if (cache.size > settings.maxCached && oldest !== undefined) cache.delete(oldest);
      return decoded;
    },
  };
}
