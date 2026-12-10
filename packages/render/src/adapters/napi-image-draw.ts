import { createCanvas, ImageData, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import type { RgbaImage } from '../ports/display-list-painter.port.js';
import type { ImageDraw } from '../ports/surface.port.js';

/**
 * Pictures on the napi compositor: each RgbaImage is uploaded to its own canvas once and drawn
 * from there on every frame that shows it (a B-roll photo stays up for seconds). Clip frames
 * share one canvas per reuseKey.
 */

/** The uploaded canvas for an image, made on first use; `reuseKey` shares one canvas. */
export interface ImageCanvas {
  (image: RgbaImage, reuseKey?: string): Canvas;
  /** Drops the image's upload and any keyed canvas whose last upload it was. */
  readonly release: (image: RgbaImage) => void;
}

function upload(canvas: Canvas, image: RgbaImage): void {
  const { width, height, data } = image;
  const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
  canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
}

interface Keyed {
  image: RgbaImage;
  readonly canvas: Canvas;
}

/**
 * Unkeyed uploads are keyed weakly by the image object, so an upload lives exactly as long as
 * its caller keeps the image (the B-roll decoder's cache decides that, not the compositor).
 * A keyed draw (a B-roll clip, a new image every frame) re-uploads into the key's one canvas
 * whenever the image object changed, so a clip costs one canvas, not one per frame.
 */
export function createImageCache(onUpload: () => void = () => undefined): ImageCanvas {
  const uploads = new WeakMap<RgbaImage, Canvas>();
  const keyed = new Map<string, Keyed>();
  const fresh = (image: RgbaImage): Canvas => {
    const canvas = createCanvas(image.width, image.height);
    upload(canvas, image);
    onUpload();
    return canvas;
  };
  const byKey = (image: RgbaImage, key: string): Canvas => {
    const hit = keyed.get(key);
    if (hit?.image === image) return hit.canvas;
    const fits = hit?.canvas.width === image.width && hit.canvas.height === image.height;
    if (hit === undefined || !fits) {
      const canvas = fresh(image);
      keyed.set(key, { image, canvas });
      return canvas;
    }
    // putImageData replaces every pixel of a same-sized canvas, so nothing of the last frame stays.
    upload(hit.canvas, image);
    hit.image = image;
    onUpload();
    return hit.canvas;
  };
  const canvasOf = (image: RgbaImage, reuseKey?: string): Canvas => {
    if (reuseKey !== undefined) return byKey(image, reuseKey);
    const hit = uploads.get(image);
    if (hit !== undefined) return hit;
    const canvas = fresh(image);
    uploads.set(image, canvas);
    return canvas;
  };
  const release = (image: RgbaImage): void => {
    uploads.delete(image);
    for (const [key, entry] of keyed) if (entry.image === image) keyed.delete(key);
  };
  return Object.assign(canvasOf, { release });
}

function clipTo(ctx: SKRSContext2D, draw: ImageDraw): void {
  const { clip, dest, radiusPx = 0 } = draw;
  if (clip !== undefined) {
    ctx.beginPath();
    ctx.rect(clip.x, clip.y, clip.width, clip.height);
    ctx.clip();
  }
  if (radiusPx > 0) {
    ctx.beginPath();
    ctx.roundRect(dest.x, dest.y, dest.width, dest.height, radiusPx);
    ctx.clip();
  }
}

/** The border is stroked on a rect inset by half its width, so it lies wholly inside `dest`. */
function strokeBorder(ctx: SKRSContext2D, draw: ImageDraw): void {
  const { border, dest, radiusPx = 0 } = draw;
  if (border === undefined || border.widthPx <= 0) return;
  const half = border.widthPx / 2;
  ctx.lineWidth = border.widthPx;
  ctx.strokeStyle = border.color;
  ctx.beginPath();
  const inner = { width: dest.width - border.widthPx, height: dest.height - border.widthPx };
  ctx.roundRect(
    dest.x + half,
    dest.y + half,
    inner.width,
    inner.height,
    Math.max(0, radiusPx - half),
  );
  ctx.stroke();
}

/** Source-over at the draw's opacity, smoothing 'high', inside its clip and rounded corners. */
export function drawImageOn(ctx: SKRSContext2D, canvas: Canvas, draw: ImageDraw): void {
  const { dest } = draw;
  const src = draw.src ?? { x: 0, y: 0, width: canvas.width, height: canvas.height };
  ctx.save();
  ctx.globalAlpha = draw.opacity;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  clipTo(ctx, draw);
  ctx.drawImage(
    canvas,
    src.x,
    src.y,
    src.width,
    src.height,
    dest.x,
    dest.y,
    dest.width,
    dest.height,
  );
  strokeBorder(ctx, draw);
  ctx.restore();
}
