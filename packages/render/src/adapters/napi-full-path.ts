import { createCanvas, ImageData, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import type { FrameView, Rect, Size } from '../domain/geometry.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { BlurLook, FrameBand, ImageDraw, RgbaRegion } from '../ports/surface.port.js';
import { createImageCache, drawImageOn, type ImageCanvas } from './napi-image-draw.js';

/**
 * The whole-frame compositor on one full-size napi canvas: every step draws straight onto it
 * and a read copies the whole frame out. The napi surface adapter checks the inputs first.
 */

/** Uploaded layers kept for reuse while the caller passes the same region object again. */
const LAYER_CACHE = 4;

interface CachedLayer {
  readonly region: RgbaRegion;
  readonly canvas: Canvas;
}

export function clamped(bytes: Uint8Array): Uint8ClampedArray {
  return new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** A region uploaded to its own canvas, reused while the same region object comes back. */
export type LayerCanvas = (region: RgbaRegion) => Canvas;

export function createLayerCache(): LayerCanvas {
  let entries: CachedLayer[] = [];
  return (region) => {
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

/** Limits drawing to `clip`, or to everything outside it (even-odd against the surface). */
function clipTo(ctx: SKRSContext2D, clip: Rect, outside: boolean): void {
  ctx.beginPath();
  if (outside) ctx.rect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.rect(clip.x, clip.y, clip.width, clip.height);
  ctx.clip(outside ? 'evenodd' : 'nonzero');
}

/** Draws `image` whole, or only its `view` rect scaled up to fill the surface (the camera). */
export function drawThrough(ctx: SKRSContext2D, image: Canvas, view: FrameView | undefined): void {
  if (view === undefined) {
    ctx.drawImage(image, 0, 0);
    return;
  }
  ctx.save();
  if (view.clip !== undefined) clipTo(ctx, view.clip, false);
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
  if (view?.clip !== undefined) {
    ctx.save();
    clipTo(ctx, view.clip, true);
    ctx.drawImage(speaker, 0, 0);
    ctx.restore();
  }
  drawThrough(ctx, speaker, view);
}

interface MaskedDraw {
  readonly frame: RgbaFrame;
  readonly view: FrameView | undefined;
}

interface Footage {
  readonly ctx: SKRSContext2D;
  /** Holds the opaque frame when a camera view must scale it. */
  readonly scratch: Canvas;
  readonly opaque: Uint8ClampedArray;
}

function drawFootage(target: Footage, frame: RgbaFrame, view: FrameView | undefined): void {
  const image = opaqueCopy(frame, target.opaque);
  // Without a camera the frame is put straight in: the exact bytes, no resampling. A clipped
  // view keeps those bytes around its clip.
  if (view === undefined || view.clip !== undefined) target.ctx.putImageData(image, 0, 0);
  if (view === undefined) return;
  target.scratch.getContext('2d').putImageData(image, 0, 0);
  drawThrough(target.ctx, target.scratch, view);
}

/** Blurred at an eighth of the size: a blur this wide cannot show the difference. */
const BLUR_SCALE = 8;

function drawBlurred(target: Footage, frame: RgbaFrame, look: BlurLook): void {
  const { width, height } = frame;
  target.scratch.getContext('2d').putImageData(opaqueCopy(frame, target.opaque), 0, 0);
  const radius = Math.max(1, Math.round(look.blurPx / BLUR_SCALE));
  const margin = radius * 3;
  const small = createCanvas(Math.ceil(width / BLUR_SCALE), Math.ceil(height / BLUR_SCALE));
  const sctx = small.getContext('2d');
  sctx.imageSmoothingQuality = 'high';
  sctx.filter = `blur(${String(radius)}px)`;
  // Drawn past the edges by three radii: the blur fades to transparent at the picture's edge.
  sctx.drawImage(
    target.scratch,
    -margin,
    -margin,
    small.width + 2 * margin,
    small.height + 2 * margin,
  );
  const { ctx } = target;
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, width, height);
  ctx.fillStyle = `rgba(0,0,0,${String(Math.min(1, Math.max(0, look.darken)))})`;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/** The dirty-rect form of putImageData copies only the band's rows, exact bytes. */
function drawBand(target: Footage, frame: RgbaFrame, band: FrameBand): void {
  const image = opaqueCopy(frame, target.opaque);
  target.ctx.putImageData(image, 0, band.destY - band.srcY, 0, band.srcY, frame.width, band.height);
}

/** The Surface's drawing steps without input checks (the adapter checks them first). */
export interface FullPath {
  clear(): void;
  drawFrame(frame: RgbaFrame, view: FrameView | undefined): void;
  drawMasked(frame: RgbaFrame, view: FrameView | undefined): void;
  drawFrameBand(frame: RgbaFrame, band: FrameBand): void;
  drawBlurredFrame(frame: RgbaFrame, look: BlurLook): void;
  drawLayer(layer: RgbaRegion): void;
  drawImage(draw: ImageDraw): void;
  read(): Uint8Array;
}

/** One recorded Surface call, kept until the frame is composited. */
export type Step =
  | { readonly kind: 'clear' }
  | { readonly kind: 'frame'; readonly frame: RgbaFrame; readonly view: FrameView | undefined }
  | { readonly kind: 'masked'; readonly frame: RgbaFrame; readonly view: FrameView | undefined }
  | { readonly kind: 'band'; readonly frame: RgbaFrame; readonly band: FrameBand }
  | { readonly kind: 'blurred'; readonly frame: RgbaFrame; readonly look: BlurLook }
  | { readonly kind: 'layer'; readonly region: RgbaRegion }
  /** `box`: the whole pixels the image can touch (composite-plan's imageBox). */
  | { readonly kind: 'image'; readonly draw: ImageDraw; readonly box: Rect };

export function replay(full: FullPath, step: Step): void {
  if (step.kind === 'clear') full.clear();
  else if (step.kind === 'frame') full.drawFrame(step.frame, step.view);
  else if (step.kind === 'masked') full.drawMasked(step.frame, step.view);
  else if (step.kind === 'band') full.drawFrameBand(step.frame, step.band);
  else if (step.kind === 'blurred') full.drawBlurredFrame(step.frame, step.look);
  else if (step.kind === 'layer') full.drawLayer(step.region);
  else full.drawImage(step.draw);
}

function footageOn(size: Size): Footage {
  return {
    ctx: createCanvas(size.width, size.height).getContext('2d'),
    scratch: createCanvas(size.width, size.height),
    opaque: new Uint8ClampedArray(size.width * size.height * 4),
  };
}

export function createFullPath(
  size: Size,
  layerCanvas: LayerCanvas,
  imageCanvas: ImageCanvas = createImageCache(),
): FullPath {
  const footage = footageOn(size);
  const { ctx } = footage;
  const speaker = createCanvas(size.width, size.height);
  return {
    clear() {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, size.width, size.height);
    },
    drawFrame(frame, view) {
      drawFootage(footage, frame, view);
    },
    drawMasked(frame, view) {
      drawMaskedWith(ctx, speaker, { frame, view });
    },
    drawFrameBand(frame, band) {
      drawBand(footage, frame, band);
    },
    drawBlurredFrame(frame, look) {
      drawBlurred(footage, frame, look);
    },
    drawLayer(layer) {
      ctx.drawImage(layerCanvas(layer), layer.box.x, layer.box.y);
    },
    drawImage(draw) {
      drawImageOn(ctx, imageCanvas(draw.image, draw.reuseKey), draw);
    },
    read() {
      // getImageData copies the pixels out into a new buffer on every call: hand that over.
      const { data } = ctx.getImageData(0, 0, size.width, size.height);
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    },
  };
}
