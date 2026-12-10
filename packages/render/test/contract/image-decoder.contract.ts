import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DecodedPicture, ImageDecoder } from '../../src/ports/image-decoder.port.js';
import type { RgbaImage } from '../../src/ports/surface.port.js';

const u16 = (n: number): Buffer => Buffer.from([(n >> 8) & 0xff, n & 0xff]);

/** A JPEG with an EXIF segment holding only the Orientation tag (big-endian, one entry). */
function withExifOrientation(jpeg: Buffer, orientation: number): Buffer {
  const tiff = Buffer.from([
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0,
    0,
    0,
    8,
    0,
    1,
    0x01,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    orientation,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const segment = Buffer.concat([Buffer.from([0xff, 0xe1]), u16(payload.length + 2), payload]);
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]);
}

/** A flat grey picture with coloured blocks, encoded by the canvas library. */
function picture(opts: {
  size: [number, number];
  blocks?: [string, number, number, number][];
  format: 'image/jpeg' | 'image/png';
  alpha?: number;
}): Buffer {
  const [w, h] = opts.size;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);
  for (const [color, x, y, side] of opts.blocks ?? []) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, side, side);
  }
  return opts.format === 'image/jpeg'
    ? canvas.toBuffer('image/jpeg', 95)
    : canvas.toBuffer('image/png');
}

function pixel(image: RgbaImage, x: number, y: number): number[] {
  const at = (y * image.width + x) * 4;
  return [...image.data.subarray(at, at + 4)];
}

function mean(image: RgbaImage): number {
  let sum = 0;
  for (let i = 0; i < image.data.length; i += 4) sum += image.data[i] ?? 0;
  return sum / (image.data.length / 4);
}

const FAR = { width: 4000, height: 4000 };

type Make = () => ImageDecoder;
type FileOf = (name: string) => string;

async function decoded(make: Make, path: string, maxSize = FAR): Promise<DecodedPicture> {
  const result = await make().decode({ path, maxSize });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function writeFixtures(file: FileOf): void {
  // Stored landscape 80x60 with red at the bottom-left: orientation 6 turns it into an
  // upright portrait 60x80 with red at the top-left.
  const stored = picture({
    size: [80, 60],
    blocks: [['#ff0000', 0, 40, 20]],
    format: 'image/jpeg',
  });
  writeFileSync(file('rot6.jpg'), withExifOrientation(stored, 6));
  const marked = picture({
    size: [80, 60],
    blocks: [
      ['#ff0000', 0, 0, 20],
      ['#00ff00', 60, 0, 20],
    ],
    format: 'image/jpeg',
  });
  for (const o of ORIENTATIONS)
    writeFileSync(file(`orient-${String(o)}.jpg`), withExifOrientation(marked, o));
  writeFileSync(file('big.jpg'), picture({ size: [8000, 6000], format: 'image/jpeg' }));
  writeFileSync(file('plain.jpg'), picture({ size: [120, 80], format: 'image/jpeg' }));
  writeFileSync(file('alpha.png'), picture({ size: [50, 40], format: 'image/png', alpha: 0.5 }));
  writeFileSync(file('note.txt'), 'this is not a picture');
}

const ORIENTATIONS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/**
 * Upright corner of the stored top-left (red) and top-right (green) blocks per EXIF orientation.
 * The same table is encode's probe contract (probe-broll.int.test.ts): the probed size and the
 * decoded size must agree for every orientation (final review I1).
 */
const UPRIGHT_CORNERS: Record<number, readonly [string, string]> = {
  1: ['TL', 'TR'],
  2: ['TR', 'TL'],
  3: ['BR', 'BL'],
  4: ['BL', 'BR'],
  5: ['TL', 'BL'],
  6: ['TR', 'BR'],
  7: ['BR', 'TR'],
  8: ['BL', 'TL'],
};

function corners(image: RgbaImage): Record<string, string> {
  const name = (x: number, y: number) => {
    const [r = 0, g = 0] = pixel(image, x, y);
    if (r > 180 && g < 90) return 'red';
    if (g > 180 && r < 90) return 'green';
    return 'grey';
  };
  const [w, h] = [image.width, image.height];
  return { TL: name(5, 5), TR: name(w - 5, 5), BL: name(5, h - 5), BR: name(w - 5, h - 5) };
}

function orientationTests(make: Make, file: FileOf): void {
  it.each(ORIENTATIONS)(
    'orientation %i JPEG decodes upright, 5–8 with sides swapped',
    async (o) => {
      const { image } = await decoded(make, file(`orient-${String(o)}.jpg`));
      expect([image.width, image.height]).toEqual(o >= 5 ? [60, 80] : [80, 60]);
      const [red, green] = UPRIGHT_CORNERS[o] ?? ['', ''];
      const found = corners(image);
      expect([found[red], found[green]]).toEqual(['red', 'green']);
    },
  );
}

function decodeTests(make: Make, file: FileOf): void {
  it('orientation 6 JPEG decodes upright (marker top-left red)', async () => {
    const { image } = await decoded(make, file('rot6.jpg'));
    expect([image.width, image.height]).toEqual([60, 80]);
    const [r, g, b] = pixel(image, 8, 8);
    expect(r).toBeGreaterThan(200);
    expect(Math.max(g ?? 0, b ?? 0)).toBeLessThan(60);
    expect(pixel(image, 8, 70)[0]).toBeLessThan(160); // bottom-left stays grey
  });

  it('48 MP JPEG decodes within maxSize keeping aspect', async () => {
    const maxSize = { width: 1000, height: 1000 };
    const { image } = await decoded(make, file('big.jpg'), maxSize);
    expect(image.width).toBeLessThanOrEqual(1000);
    expect(image.height).toBeLessThanOrEqual(1000);
    expect(Math.abs(image.width / image.height - 4 / 3)).toBeLessThan(0.01);
    expect(image.data.length).toBe(image.width * image.height * 4);
  });

  it('never scales up', async () => {
    const { image } = await decoded(make, file('plain.jpg'));
    expect([image.width, image.height]).toEqual([120, 80]);
  });

  it('transparent PNG keeps alpha and hasAlpha true; JPEG hasAlpha false', async () => {
    const png = await decoded(make, file('alpha.png'));
    const jpeg = await decoded(make, file('plain.jpg'));
    expect(png.hasAlpha).toBe(true);
    expect(Math.abs((pixel(png.image, 10, 10)[3] ?? 0) - 128)).toBeLessThan(3);
    expect(jpeg.hasAlpha).toBe(false);
  });

  it('missing file -> BROLL_FILE_NOT_FOUND; a text file -> BROLL_UNSUPPORTED', async () => {
    const gone = await make().decode({ path: file('gone.jpg'), maxSize: FAR });
    const text = await make().decode({ path: file('note.txt'), maxSize: FAR });
    expect(!gone.ok && gone.error.code).toBe('BROLL_FILE_NOT_FOUND');
    expect(!text.ok && text.error.code).toBe('BROLL_UNSUPPORTED');
  });
}

async function backdrop(make: Make, req: Parameters<ImageDecoder['blurredBackdrop']>[0]) {
  const result = await make().blurredBackdrop(req);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function backdropTests(make: Make, file: FileOf): void {
  it('blurredBackdrop returns size x 4 opaque bytes, darker than the source mean', async () => {
    const { image } = await decoded(make, file('plain.jpg'));
    const size = { width: 54, height: 96 };
    const out = await backdrop(make, { image, size, blurPx: 12, darken: 0.5 });
    expect([out.width, out.height, out.data.length]).toEqual([54, 96, 54 * 96 * 4]);
    for (let i = 3; i < out.data.length; i += 4) expect(out.data[i]).toBe(255);
    expect(mean(out)).toBeLessThan(mean(image) * 0.7);
  });

  it('backdrop corners are opaque and as bright as the picture (no fade at the edge)', async () => {
    const flat = { width: 80, height: 60, data: new Uint8Array(80 * 60 * 4).fill(200) };
    for (let i = 3; i < flat.data.length; i += 4) flat.data[i] = 255;
    const size = { width: 108, height: 192 };
    const out = await backdrop(make, { image: flat, size, blurPx: 40, darken: 0 });
    for (const [x, y] of [
      [0, 0],
      [107, 0],
      [0, 191],
      [107, 191],
    ] as const) {
      const [r, , , a] = pixel(out, x, y);
      expect(a).toBe(255);
      expect(Math.abs((r ?? 0) - 200)).toBeLessThan(4);
    }
  });
}

/** What every ImageDecoder must do. `make` gets a fresh decoder per test. */
export function imageDecoderContract(name: string, make: Make): void {
  describe(`ImageDecoder contract: ${name}`, () => {
    let dir = '';
    const file: FileOf = (n) => join(dir, n);
    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'decoder-'));
      writeFixtures(file);
    });
    afterAll(() => {
      rmSync(dir, { recursive: true, force: true });
    });
    decodeTests(make, file);
    orientationTests(make, file);
    backdropTests(make, file);
  });
}
