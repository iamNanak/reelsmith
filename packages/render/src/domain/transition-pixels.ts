/**
 * Pixel steps for cut transitions, on unpremultiplied RGBA frames. Pure: each returns a new
 * buffer and never touches its input. Alpha (the person mask) moves with the picture where the
 * picture moves, and is kept where only colour changes.
 */

export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

const clampIndex = (value: number, max: number): number => Math.min(max, Math.max(0, value));

/** Every pixel moved `amount` (0–1) of the way to `colour`; alpha kept. */
export function blendTowards(
  src: Pixels,
  colour: readonly [number, number, number],
  amount: number,
): Uint8Array {
  const out = new Uint8Array(src.data);
  const a = Math.min(1, Math.max(0, amount));
  if (a === 0) return out;
  for (let i = 0; i < out.length; i += 4) {
    for (let c = 0; c < 3; c += 1) {
      const value = out[i + c] ?? 0;
      out[i + c] = Math.round(value + ((colour[c] ?? 0) - value) * a);
    }
  }
  return out;
}

/** One box pass along rows (step 4) or columns (step 4 × width), RGB only, edges clamped. */
function boxPass(
  data: Uint8Array,
  line: { count: number; length: number; stride: number; step: number; radius: number },
): Uint8Array {
  const out = new Uint8Array(data);
  const { count, length, stride, step, radius } = line;
  const size = radius * 2 + 1;
  for (let l = 0; l < count; l += 1) {
    const base = l * stride;
    for (let c = 0; c < 3; c += 1) {
      let sum = 0;
      for (let k = -radius; k <= radius; k += 1)
        sum += data[base + clampIndex(k, length - 1) * step + c] ?? 0;
      for (let p = 0; p < length; p += 1) {
        out[base + p * step + c] = Math.round(sum / size);
        const add = data[base + clampIndex(p + radius + 1, length - 1) * step + c] ?? 0;
        const drop = data[base + clampIndex(p - radius, length - 1) * step + c] ?? 0;
        sum += add - drop;
      }
    }
  }
  return out;
}

/** Box blur, two passes per axis (close to a Gaussian); a radius of 0 skips that axis. */
export function boxBlur(
  src: Pixels,
  radius: { readonly x: number; readonly y: number },
): Uint8Array {
  let data: Uint8Array = new Uint8Array(src.data);
  const rx = Math.round(radius.x);
  const ry = Math.round(radius.y);
  for (let pass = 0; pass < 2; pass += 1) {
    if (rx > 0) {
      data = boxPass(data, {
        count: src.height,
        length: src.width,
        stride: src.width * 4,
        step: 4,
        radius: rx,
      });
    }
    if (ry > 0) {
      data = boxPass(data, {
        count: src.width,
        length: src.height,
        stride: 4,
        step: src.width * 4,
        radius: ry,
      });
    }
  }
  return data;
}

/** The picture moved `dx` pixels right (negative: left); the uncovered edge repeats the border. */
export function shiftX(src: Pixels, dx: number): Uint8Array {
  const shift = Math.round(dx);
  const out = new Uint8Array(src.data.length);
  const { width, height } = src;
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const from = row + clampIndex(x - shift, width - 1) * 4;
      out.set(src.data.subarray(from, from + 4), row + x * 4);
    }
  }
  return out;
}

export interface GlitchLook {
  /** Red moves this many px right and blue as many left. */
  readonly splitPx: number;
  /** Horizontal bands and how far each moves, in px. */
  readonly bands: readonly { readonly y: number; readonly height: number; readonly dx: number }[];
}

/** RGB split plus shifted bands; alpha follows the bands. */
export function glitch(src: Pixels, look: GlitchLook): Uint8Array {
  const { width, height } = src;
  const out = new Uint8Array(src.data.length);
  const bandShift = new Int32Array(height);
  for (const band of look.bands) {
    for (let y = band.y; y < Math.min(height, band.y + band.height); y += 1)
      bandShift[y] = Math.round(band.dx);
  }
  const split = Math.round(look.splitPx);
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4;
    const dx = bandShift[y] ?? 0;
    for (let x = 0; x < width; x += 1) {
      const at = (offset: number) => row + clampIndex(x - dx - offset, width - 1) * 4;
      const o = row + x * 4;
      out[o] = src.data[at(split)] ?? 0;
      out[o + 1] = src.data[at(0) + 1] ?? 0;
      out[o + 2] = src.data[at(-split) + 2] ?? 0;
      out[o + 3] = src.data[at(0) + 3] ?? 0;
    }
  }
  return out;
}
