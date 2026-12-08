import type { Size } from '../domain/geometry.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { FrameBand, RgbaRegion, Surface } from '../ports/surface.port.js';
import { createFullPath, createLayerCache } from './napi-full-path.js';

/**
 * The compositor, on @napi-rs/canvas (native Skia). It blends fast where CanvasKit is slow
 * (0006 point 2). putImageData stores premultiplied pixels, so the background forces alpha to
 * 255 first or the colour under a transparent mask pixel would be lost (0006 point 3).
 */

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

export function createNapiSurface(size: Size): Surface {
  const full = createFullPath(size, createLayerCache());
  return {
    width: size.width,
    height: size.height,
    clear() {
      full.clear();
    },
    drawFrame(frame, view) {
      checkFrame(frame, size);
      full.drawFrame(frame, view);
    },
    drawMasked(frame, view) {
      checkFrame(frame, size);
      full.drawMasked(frame, view);
    },
    drawFrameBand(frame, band) {
      checkFrame(frame, size);
      checkBand(band, size);
      full.drawFrameBand(frame, band);
    },
    drawLayer(layer) {
      checkRegion(layer, size);
      full.drawLayer(layer);
    },
    read: () => full.read(),
  };
}
