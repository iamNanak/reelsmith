import { createCanvas, ImageData, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import type { Rect, Size } from '../domain/geometry.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { FrameBand, RgbaRegion, Surface } from '../ports/surface.port.js';

/**
 * The compositor, on @napi-rs/canvas (native Skia). It blends fast where CanvasKit is slow
 * (0006 point 2). putImageData stores premultiplied pixels, so the background forces alpha to
 * 255 first or the colour under a transparent mask pixel would be lost (0006 point 3).
 */

/** Uploaded layers kept for reuse while the caller passes the same region object again. */
const LAYER_CACHE = 4;

interface CachedLayer {
  readonly region: RgbaRegion;
  readonly canvas: Canvas;
}

function clamped(bytes: Uint8Array): Uint8ClampedArray {
  return new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function checkFrame(frame: RgbaFrame, size: Size): void {
  const expected = size.width * size.height * 4;
  if (
    frame.width !== size.width ||
    frame.height !== size.height ||
    frame.data.length !== expected
  ) {
    throw new Error(
      `frame is ${String(frame.width)}×${String(frame.height)} (${String(frame.data.length)} bytes), expected ${String(size.width)}×${String(size.height)}`,
    );
  }
}

function checkBand(band: FrameBand, size: Size): void {
  const { srcY, destY, height } = band;
  const fits = (y: number) => Number.isInteger(y) && y >= 0 && y + height <= size.height;
  if (!fits(srcY) || !fits(destY) || !Number.isInteger(height) || height <= 0) {
    throw new Error(`frame band ${JSON.stringify(band)} does not fit the surface`);
  }
}

function checkRegion(region: RgbaRegion, size: Size): void {
  const { x, y, width, height } = region.box;
  const inside = x >= 0 && y >= 0 && x + width <= size.width && y + height <= size.height;
  // Producers clip to whole pixels; a fractional box would be resampled, so it is a bug.
  const whole = Number.isInteger(x) && Number.isInteger(y);
  if (!inside || !whole || width <= 0 || height <= 0 || region.data.length !== width * height * 4) {
    throw new Error(`layer region ${JSON.stringify(region.box)} does not fit the surface`);
  }
}

function createLayerCache() {
  let entries: CachedLayer[] = [];
  return (region: RgbaRegion): Canvas => {
    const hit = entries.find((entry) => entry.region === region);
    if (hit !== undefined) return hit.canvas;
    const { width, height } = region.box;
    const canvas = createCanvas(width, height);
    const image = new ImageData(clamped(region.data), width, height);
    canvas.getContext('2d').putImageData(image, 0, 0);
    entries = [{ region, canvas }, ...entries].slice(0, LAYER_CACHE);
    return canvas;
  };
}

function opaqueCopy(frame: RgbaFrame, scratch: Uint8ClampedArray): ImageData {
  scratch.set(frame.data);
  for (let i = 3; i < scratch.length; i += 4) scratch[i] = 255;
  return new ImageData(scratch, frame.width, frame.height);
}

/** Draws `image` whole, or only its `view` rect scaled up to fill the surface (the camera). */
function drawThrough(ctx: SKRSContext2D, image: Canvas, view: Rect | undefined): void {
  if (view === undefined) {
    ctx.drawImage(image, 0, 0);
    return;
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const { width, height } = image;
  ctx.drawImage(image, view.x, view.y, view.width, view.height, 0, 0, width, height);
  ctx.restore();
}

function drawMaskedWith(ctx: SKRSContext2D, speaker: Canvas, input: MaskedDraw): void {
  // The frame's alpha is the person mask: the upload keeps only the person, then it is
  // blended source-over onto the background and cue.
  const { frame, view } = input;
  speaker.getContext('2d').putImageData(new ImageData(clamped(frame.data), frame.width), 0, 0);
  drawThrough(ctx, speaker, view);
}

interface MaskedDraw {
  readonly frame: RgbaFrame;
  readonly view: Rect | undefined;
}

interface Footage {
  readonly ctx: SKRSContext2D;
  /** Holds the opaque frame when a camera view must scale it. */
  readonly scratch: Canvas;
  readonly opaque: Uint8ClampedArray;
}

function drawFootage(target: Footage, frame: RgbaFrame, view: Rect | undefined): void {
  const image = opaqueCopy(frame, target.opaque);
  // Without a camera the frame is put straight in: the exact bytes, no resampling.
  if (view === undefined) {
    target.ctx.putImageData(image, 0, 0);
    return;
  }
  target.scratch.getContext('2d').putImageData(image, 0, 0);
  drawThrough(target.ctx, target.scratch, view);
}

/** The dirty-rect form of putImageData copies only the band's rows, exact bytes. */
function drawBand(target: Footage, frame: RgbaFrame, band: FrameBand): void {
  const image = opaqueCopy(frame, target.opaque);
  target.ctx.putImageData(image, 0, band.destY - band.srcY, 0, band.srcY, frame.width, band.height);
}

export function createNapiSurface(size: Size): Surface {
  const canvas = createCanvas(size.width, size.height);
  const ctx = canvas.getContext('2d');
  const speaker = createCanvas(size.width, size.height);
  const footage: Footage = {
    ctx,
    scratch: createCanvas(size.width, size.height),
    opaque: new Uint8ClampedArray(size.width * size.height * 4),
  };
  const layerCanvas = createLayerCache();
  return {
    width: size.width,
    height: size.height,
    clear() {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, size.width, size.height);
    },
    drawFrame(frame, view) {
      checkFrame(frame, size);
      drawFootage(footage, frame, view);
    },
    drawMasked(frame, view) {
      checkFrame(frame, size);
      drawMaskedWith(ctx, speaker, { frame, view });
    },
    drawFrameBand(frame, band) {
      checkFrame(frame, size);
      checkBand(band, size);
      drawBand(footage, frame, band);
    },
    drawLayer(layer) {
      checkRegion(layer, size);
      ctx.drawImage(layerCanvas(layer), layer.box.x, layer.box.y);
    },
    read() {
      // getImageData copies the pixels out into a new buffer on every call: hand that over.
      const { data } = ctx.getImageData(0, 0, size.width, size.height);
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    },
  };
}
