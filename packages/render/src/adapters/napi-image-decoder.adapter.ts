import { readFile } from 'node:fs/promises';
import { createCanvas, ImageData, loadImage, type Canvas } from '@napi-rs/canvas';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { coverSource } from '../domain/broll-layout.js';
import type { Size } from '../domain/geometry.js';
import type { DecodedPicture, ImageDecoder } from '../ports/image-decoder.port.js';
import type { RgbaImage } from '../ports/surface.port.js';

/**
 * Picture decoding on @napi-rs/canvas (0014): `loadImage` applies the EXIF orientation and the
 * embedded colour profile, so the pixels come out upright and in sRGB. The backdrop is blurred at
 * a quarter of its size (a blur that wide cannot show the difference, and it is 16x cheaper).
 */

const BACKDROP_SCALE = 4;

type Decoded = Result<DecodedPicture, EngineError>;

function fileProblem(path: string, error: unknown): EngineError {
  const code = (error as { code?: string }).code;
  if (code === 'ENOENT') {
    return engineError(
      'BROLL_FILE_NOT_FOUND',
      `B-roll picture ${path} was not found.`,
      'Check the path; the file may have been moved or deleted.',
    );
  }
  return engineError(
    'BROLL_UNSUPPORTED',
    `B-roll picture ${path} could not be read (${code ?? 'unknown error'}).`,
    'Check that the file is readable.',
  );
}

const unsupported = (path: string): EngineError =>
  engineError(
    'BROLL_UNSUPPORTED',
    `B-roll picture ${path} is not a picture this engine can decode.`,
    'Save it as JPEG or PNG and try again.',
  );

function fitSize(from: Size, max: Size): Size {
  const scale = Math.min(1, max.width / from.width, max.height / from.height);
  return {
    width: Math.max(1, Math.round(from.width * scale)),
    height: Math.max(1, Math.round(from.height * scale)),
  };
}

function toImage(canvas: Canvas): RgbaImage {
  const { data, width, height } = canvas
    .getContext('2d')
    .getImageData(0, 0, canvas.width, canvas.height);
  return { width, height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

function anyTransparent(data: Uint8Array): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true;
  return false;
}

async function decode(req: { path: string; maxSize: Size }): Promise<Decoded> {
  let bytes: Buffer;
  try {
    bytes = await readFile(req.path);
  } catch (error) {
    return err(fileProblem(req.path, error));
  }
  let source;
  try {
    source = await loadImage(bytes);
  } catch {
    return err(unsupported(req.path));
  }
  if (source.width < 1 || source.height < 1) return err(unsupported(req.path));
  const size = fitSize(source, req.maxSize);
  const canvas = createCanvas(size.width, size.height);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, size.width, size.height);
  const image = toImage(canvas);
  return ok({ image, hasAlpha: anyTransparent(image.data) });
}

function toCanvas(image: RgbaImage): Canvas {
  const canvas = createCanvas(image.width, image.height);
  const pixels = new Uint8ClampedArray(
    image.data.buffer,
    image.data.byteOffset,
    image.data.byteLength,
  );
  canvas.getContext('2d').putImageData(new ImageData(pixels, image.width, image.height), 0, 0);
  return canvas;
}

interface BackdropReq {
  readonly image: RgbaImage;
  readonly size: Size;
  readonly blurPx: number;
  readonly darken: number;
}

/**
 * The canvas blur fades to transparent where the picture meets the canvas edge, so the picture
 * is drawn larger than the canvas by three blur radii on every side, over an opaque black fill.
 */
function blurSmall(req: BackdropReq, small: Size): Canvas {
  const radius = Math.ceil(req.blurPx / BACKDROP_SCALE);
  const margin = radius * 3;
  const over = { width: small.width + 2 * margin, height: small.height + 2 * margin };
  const part = coverSource(req.image, over);
  const canvas = createCanvas(small.width, small.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, small.width, small.height);
  ctx.imageSmoothingQuality = 'high';
  if (radius > 0) ctx.filter = `blur(${String(radius)}px)`;
  const to = { x: -margin, y: -margin, ...over };
  ctx.drawImage(
    toCanvas(req.image),
    part.x,
    part.y,
    part.width,
    part.height,
    to.x,
    to.y,
    to.width,
    to.height,
  );
  return canvas;
}

function blurredBackdrop(req: BackdropReq): Promise<Result<RgbaImage, EngineError>> {
  const { width, height } = req.size;
  const small = {
    width: Math.max(1, Math.ceil(width / BACKDROP_SCALE)),
    height: Math.max(1, Math.ceil(height / BACKDROP_SCALE)),
  };
  const full = createCanvas(width, height);
  const out = full.getContext('2d');
  out.fillStyle = '#000000';
  out.fillRect(0, 0, width, height);
  out.imageSmoothingQuality = 'high';
  out.drawImage(blurSmall(req, small), 0, 0, width, height);
  out.fillStyle = `rgba(0,0,0,${String(Math.min(1, Math.max(0, req.darken)))})`;
  out.fillRect(0, 0, width, height);
  return Promise.resolve(ok(toImage(full)));
}

export function createNapiImageDecoder(): ImageDecoder {
  return { decode, blurredBackdrop };
}
