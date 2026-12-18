import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { createCanvas, Image } from '@napi-rs/canvas';
import type { ImageSource, RgbaImage } from '../ports/display-list-painter.port.js';

export interface FsImageSourceOptions {
  /**
   * Longest side kept after decoding, for pictures up to twice as long as wide; bigger ones are
   * scaled down once. A longer picture (a full-page screenshot) keeps its short side up to half
   * this, so its text stays sharp, with its long side capped at 16 384 px.
   */
  readonly maxSide?: number;
  /** Files bigger than this are not read at all. */
  readonly maxBytes?: number;
  /** Decoded pictures kept in memory, most recently used first. */
  readonly maxCached?: number;
  /** The emoji pack: `emoji:<code>` refs decode from `join(dir, fileFor(code))`. */
  readonly emoji?: { readonly dir: string; readonly fileFor: (code: string) => string };
}

const IMAGE_FILE = /\.(?:jpe?g|png|webp)$/iu;
const DEFAULTS = { maxSide: 2160, maxBytes: 40 * 1024 * 1024, maxCached: 8 };
const EMOJI_PREFIX = 'emoji:';
/** Code points in hex joined by `_`, as viz writes them: never a path of its own. */
const EMOJI_CODE = /^[0-9a-f]{4,6}(?:_[0-9a-f]{4,6})*$/u;
const MAX_LONG_SIDE = 16384;

/** Decode scale: long side to `maxSide`, but a long picture keeps its short side to `maxSide / 2`. */
function decodeScale(width: number, height: number, maxSide: number): number {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  return Math.min(1, Math.max(maxSide / long, maxSide / 2 / short), MAX_LONG_SIDE / long);
}

function decode(path: string, options: Limits): RgbaImage | undefined {
  if (!isAbsolute(path) || !IMAGE_FILE.test(path)) return undefined;
  try {
    if (statSync(path).size > options.maxBytes) return undefined;
    const picture = new Image();
    picture.src = readFileSync(path);
    if (picture.width === 0 || picture.height === 0) return undefined;
    const scale = decodeScale(picture.width, picture.height, options.maxSide);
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

type Limits = typeof DEFAULTS;

/** The file a ref names: an absolute path as is, `emoji:<code>` inside the emoji pack. */
function fileOf(ref: string, emoji: FsImageSourceOptions['emoji']): string | undefined {
  if (!ref.startsWith(EMOJI_PREFIX)) return ref;
  const code = ref.slice(EMOJI_PREFIX.length);
  if (emoji === undefined || !EMOJI_CODE.test(code)) return undefined;
  return join(emoji.dir, emoji.fileFor(code));
}

/**
 * Pictures that display lists name by absolute path (JPEG, PNG, WebP), or as `emoji:<code>`
 * from the emoji pack when `emoji` is given, decoded synchronously with Skia on first use and
 * kept in a small cache. Anything else is unknown (undefined). Misses are never cached: the
 * source lives as long as the server, so a picture or emoji pack installed after a miss is
 * found on the next look.
 */
export function createFsImageSource(options: FsImageSourceOptions = {}): ImageSource {
  const { emoji, ...limits } = options;
  const settings: Limits = { ...DEFAULTS, ...limits };
  const cache = new Map<string, RgbaImage>();
  return {
    image(ref) {
      const hit = cache.get(ref);
      if (hit !== undefined) {
        cache.delete(ref);
        cache.set(ref, hit);
        return hit;
      }
      const file = fileOf(ref, emoji);
      const decoded = file === undefined ? undefined : decode(file, settings);
      if (decoded === undefined) return undefined;
      cache.set(ref, decoded);
      const oldest = cache.keys().next().value;
      if (cache.size > settings.maxCached && oldest !== undefined) cache.delete(oldest);
      return decoded;
    },
  };
}
