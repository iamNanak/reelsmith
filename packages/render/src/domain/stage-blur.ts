import type { RgbaImage } from '../ports/surface.port.js';

/**
 * A cheap heavy blur for the stage backdrop: the frame averaged down to a few dozen pixels
 * across, softened twice more, then left to the painter's cubic upscale. Small and replaceable
 * once a shared stage backdrop lands.
 */

/** Width of the small copy: 1080 px wide frames shrink 30×, so faces and text are gone. */
const SMALL_WIDTH = 36;
const SOFTEN_PASSES = 2;

/** Averages every source pixel into the small copy (box filter, opaque). */
function shrink(frame: RgbaImage, width: number, height: number): Float32Array {
  const sums = new Float32Array(width * height * 4);
  for (let y = 0; y < frame.height; y += 1) {
    const sy = Math.min(height - 1, Math.floor((y * height) / frame.height));
    for (let x = 0; x < frame.width; x += 1) {
      const sx = Math.min(width - 1, Math.floor((x * width) / frame.width));
      const from = (y * frame.width + x) * 4;
      const to = (sy * width + sx) * 4;
      sums[to] = (sums[to] ?? 0) + (frame.data[from] ?? 0);
      sums[to + 1] = (sums[to + 1] ?? 0) + (frame.data[from + 1] ?? 0);
      sums[to + 2] = (sums[to + 2] ?? 0) + (frame.data[from + 2] ?? 0);
      sums[to + 3] = (sums[to + 3] ?? 0) + 1;
    }
  }
  return sums;
}

/** The mean of one channel over the 3×3 around (x, y), edges clamped. */
function boxMean(rgb: Float32Array, at: { x: number; y: number; c: number; w: number; h: number }) {
  let sum = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    const ny = Math.min(at.h - 1, Math.max(0, at.y + dy));
    for (let dx = -1; dx <= 1; dx += 1) {
      const nx = Math.min(at.w - 1, Math.max(0, at.x + dx));
      sum += rgb[(ny * at.w + nx) * 3 + at.c] ?? 0;
    }
  }
  return sum / 9;
}

/** One 3×3 box pass over RGB. */
function soften(rgb: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(rgb.length);
  for (let i = 0; i < w * h * 3; i += 1) {
    const c = i % 3;
    const p = (i - c) / 3;
    out[i] = boxMean(rgb, { x: p % w, y: Math.floor(p / w), c, w, h });
  }
  return out;
}

/** The frame, blurred past recognition, as a small opaque image the painter stretches. */
export function stageBlur(frame: RgbaImage): RgbaImage {
  const width = Math.min(frame.width, SMALL_WIDTH);
  const height = Math.max(1, Math.round((frame.height * width) / frame.width));
  const sums = shrink(frame, width, height);
  let rgb: Float32Array = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    const n = Math.max(1, sums[i * 4 + 3] ?? 1);
    for (let c = 0; c < 3; c += 1) rgb[i * 3 + c] = (sums[i * 4 + c] ?? 0) / n;
  }
  for (let pass = 0; pass < SOFTEN_PASSES; pass += 1) rgb = soften(rgb, width, height);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    for (let c = 0; c < 3; c += 1) data[i * 4 + c] = Math.round(rgb[i * 3 + c] ?? 0);
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}
