import { createCanvas, ImageData, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import type { RgbaImage } from '../ports/display-list-painter.port.js';
import type { ImageDraw } from '../ports/surface.port.js';

/**
 * Pictures on the napi compositor: each RgbaImage is uploaded to its own canvas once and drawn
 * from there on every frame that shows it (a B-roll photo stays up for seconds).
 */

/** The uploaded canvas for an image, made on first use. */
export type ImageCanvas = (image: RgbaImage) => Canvas;

/**
 * Keyed weakly by the image object, so an upload lives exactly as long as its caller keeps the
 * image (the B-roll decoder's cache decides that, not the compositor).
 */
export function createImageCache(onUpload: () => void = () => undefined): ImageCanvas {
  const uploads = new WeakMap<RgbaImage, Canvas>();
  return (image) => {
    const hit = uploads.get(image);
    if (hit !== undefined) return hit;
    const { width, height, data } = image;
    const canvas = createCanvas(width, height);
    const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
    canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
    uploads.set(image, canvas);
    onUpload();
    return canvas;
  };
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
