import type { FrameView, Rect, Size } from '../../src/domain/geometry.js';
import type { RgbaFrame } from '../../src/ports/frame.port.js';
import type { FrameBand, RgbaRegion, Surface } from '../../src/ports/surface.port.js';
import { blendPixel } from './fake-blend.js';
import { imageDrawer } from './fake-surface-image.js';

/** Plain-JS compositor with the Surface contract's maths (source-over, unpremultiplied in). */
export interface FakeSurface extends Surface {
  /** Pass names in call order, for pass-order tests. */
  readonly calls: string[];
}

function checkFrame(frame: RgbaFrame, size: Size): void {
  if (frame.width !== size.width || frame.height !== size.height) {
    throw new Error(`frame is ${String(frame.width)}×${String(frame.height)}`);
  }
  if (frame.data.length !== size.width * size.height * 4) throw new Error('frame bytes');
}

function blendRegion(pixels: Uint8Array, layer: RgbaRegion, size: Size): void {
  const { x, y, width, height } = layer.box;
  const whole = Number.isInteger(x) && Number.isInteger(y);
  if (!whole || x < 0 || y < 0 || x + width > size.width || y + height > size.height) {
    throw new Error('layer region does not fit the surface');
  }
  if (layer.data.length !== width * height * 4) throw new Error('layer bytes');
  for (let row = 0; row < height; row += 1) {
    for (let col = 0; col < width; col += 1) {
      const at = ((y + row) * size.width + x + col) * 4;
      blendPixel(pixels, at, { data: layer.data, at: (row * width + col) * 4 });
    }
  }
}

const inside = (clip: Rect | undefined, x: number, y: number) =>
  clip === undefined ||
  (x >= clip.x && x < clip.x + clip.width && y >= clip.y && y < clip.y + clip.height);

/**
 * The camera: `view` of the frame scaled to fill it, nearest pixel (the real one filters);
 * outside a view's clip the frame as it is, and where the view reaches past the frame nothing.
 */
function viewed(frame: RgbaFrame, view: FrameView | undefined): Uint8Array {
  if (view === undefined) return frame.data;
  const { width, height } = frame;
  const out = frame.data.slice();
  for (let y = 0; y < height; y += 1) {
    const ry = Math.floor(view.y + ((y + 0.5) * view.height) / height);
    const sy = Math.min(height - 1, ry);
    for (let x = 0; x < width; x += 1) {
      if (!inside(view.clip, x, y)) continue;
      const rx = Math.floor(view.x + ((x + 0.5) * view.width) / width);
      const sx = Math.min(width - 1, rx);
      const at = (y * width + x) * 4;
      // A view past the frame (a stage) draws nothing there, as the canvas clips its source.
      if (rx < 0 || ry < 0 || rx > width + 1 || ry > height + 1) {
        out.fill(0, at, at + 4);
        continue;
      }
      const from = (sy * width + sx) * 4;
      out.set(frame.data.subarray(from, from + 4), at);
    }
  }
  return out;
}

/** Copies the band's rows of the frame into the surface, opaque. */
function copyBand(pixels: Uint8Array, frame: RgbaFrame, band: FrameBand): void {
  const { srcY, destY, height } = band;
  const fits = (y: number) => y >= 0 && y + height <= frame.height;
  if (!fits(srcY) || !fits(destY) || height <= 0) throw new Error('band does not fit');
  const rowBytes = frame.width * 4;
  const rows = frame.data.subarray(srcY * rowBytes, (srcY + height) * rowBytes);
  pixels.set(rows, destY * rowBytes);
  for (let i = destY * rowBytes + 3; i < (destY + height) * rowBytes; i += 4) pixels[i] = 255;
}

export function createFakeSurface(size: Size): FakeSurface {
  const pixels = new Uint8Array(size.width * size.height * 4);
  const calls: string[] = [];
  const full = { x: 0, y: 0, width: size.width, height: size.height };
  return {
    width: size.width,
    height: size.height,
    calls,
    clear() {
      calls.push('clear');
      pixels.fill(0);
      for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
    },
    drawFrame(frame, view) {
      checkFrame(frame, size);
      calls.push(view === undefined ? 'frame' : 'frame+camera');
      pixels.set(viewed(frame, view));
      for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
    },
    drawMasked(frame, view) {
      checkFrame(frame, size);
      calls.push(view === undefined ? 'masked' : 'masked+camera');
      blendRegion(pixels, { box: full, data: viewed(frame, view) }, size);
    },
    drawFrameBand(frame, band) {
      checkFrame(frame, size);
      copyBand(pixels, frame, band);
      calls.push('band');
    },
    drawLayer(layer) {
      calls.push('layer');
      blendRegion(pixels, layer, size);
    },
    drawImage: imageDrawer({ pixels, size, calls }),
    read() {
      return pixels.slice();
    },
  };
}
