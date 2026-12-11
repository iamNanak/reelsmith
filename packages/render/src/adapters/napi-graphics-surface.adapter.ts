import { createCanvas, ImageData, type SKRSContext2D } from '@napi-rs/canvas';
import type { Size } from '../domain/geometry.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { ImageDraw, Surface } from '../ports/surface.port.js';
import { clamped, createLayerCache, drawThrough } from './napi-full-path.js';
import { createImageCache, drawImageOn } from './napi-image-draw.js';

function checkSize(frame: RgbaFrame, size: Size): void {
  const bytes = size.width * size.height * 4;
  if (frame.width !== size.width || frame.height !== size.height || frame.data.length !== bytes) {
    throw new Error(
      `frame is ${String(frame.width)}×${String(frame.height)}, expected ${String(size.width)}×${String(size.height)}`,
    );
  }
}

/** B-roll pictures are graphics too: they land on the editor's overlay track. */
function imageDrawer(ctx: SKRSContext2D): (draw: ImageDraw) => void {
  const imageCanvas = createImageCache();
  return (draw) => {
    drawImageOn(ctx, imageCanvas(draw.image), draw);
  };
}

/** A cut's flash under everything drawn so far: where the footage sits in the editor. */
function washUnder(ctx: SKRSContext2D, size: Size): NonNullable<Surface['drawWash']> {
  return ({ colour, amount }) => {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = `rgba(${colour.join(',')},${String(amount)})`;
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.restore();
  };
}

/** The footage (plain or a blurred stage backdrop) is the editor's video track: transparent here. */
function clearsFootage(clearAll: () => void, size: Size): (frame: RgbaFrame) => void {
  return (frame) => {
    checkSize(frame, size);
    clearAll();
  };
}

/**
 * The graphics-only compositor for the project export's overlay: the same passes draw onto a
 * transparent canvas. Footage clears to transparent instead of drawing, and the speaker cut-out
 * erases what lies under the person (destination-out by the mask), so behind-speaker graphics
 * still sit behind the person in the editor. `read()` gives unpremultiplied RGBA with alpha.
 */
export function createNapiGraphicsSurface(size: Size): Surface {
  const canvas = createCanvas(size.width, size.height);
  const ctx = canvas.getContext('2d');
  const speaker = createCanvas(size.width, size.height);
  const layerCanvas = createLayerCache();
  const clearAll = () => {
    ctx.clearRect(0, 0, size.width, size.height);
  };
  const footageClears = clearsFootage(clearAll, size);
  return {
    width: size.width,
    height: size.height,
    clear: clearAll,
    drawFrame: footageClears,
    drawMasked(frame, view) {
      checkSize(frame, size);
      speaker.getContext('2d').putImageData(new ImageData(clamped(frame.data), frame.width), 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      drawThrough(ctx, speaker, view);
      ctx.restore();
    },
    drawBlurredFrame: footageClears,
    drawFrameBand(frame, band) {
      checkSize(frame, size);
      ctx.clearRect(0, band.destY, size.width, band.height);
    },
    drawLayer(layer) {
      ctx.drawImage(layerCanvas(layer), layer.box.x, layer.box.y);
    },
    drawImage: imageDrawer(ctx),
    drawWash: washUnder(ctx, size),
    read() {
      const { data } = ctx.getImageData(0, 0, size.width, size.height);
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    },
  };
}
