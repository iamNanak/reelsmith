import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { RgbaImage } from '../ports/display-list-painter.port.js';
import type { EmojiImages } from '../ports/emoji-frames.port.js';

/** Decoded side: close to the size pops are drawn at, so the painter barely resamples. */
const SIDE = 192;

export interface FsEmojiImagesOptions {
  /** The asset store's emoji folder. */
  readonly dir: string;
  /** Code → file under `dir` (viz's `emojiFileName`). */
  readonly fileFor: (code: string) => string;
}

async function decode(path: string): Promise<RgbaImage | undefined> {
  try {
    const image = await loadImage(path);
    const canvas = createCanvas(SIDE, SIDE);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, SIDE, SIDE);
    const { data } = ctx.getImageData(0, 0, SIDE, SIDE);
    return {
      width: SIDE,
      height: SIDE,
      data: new Uint8Array(data.buffer, data.byteOffset, data.length),
    };
  } catch {
    return undefined;
  }
}

/** Emoji PNGs from the asset store's folder, decoded once per render. */
export function createFsEmojiImages(options: FsEmojiImagesOptions): EmojiImages {
  return {
    async load(codes) {
      const unique = [...new Set(codes)];
      const decoded = await Promise.all(
        unique.map((code) => decode(join(options.dir, options.fileFor(code)))),
      );
      const byRef = new Map<string, RgbaImage>();
      const missing: string[] = [];
      unique.forEach((code, i) => {
        const image = decoded[i];
        if (image === undefined) missing.push(code);
        else byRef.set(`emoji:${code}`, image);
      });
      return { images: { image: (ref) => byRef.get(ref) }, missing };
    },
  };
}
