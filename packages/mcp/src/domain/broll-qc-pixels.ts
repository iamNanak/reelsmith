/** A small RGB frame read from the source for checking, never for the render. */
export interface PixelFrame {
  readonly atMs: number;
  readonly width: number;
  readonly height: number;
  /** Packed RGB, width × height × 3 bytes. */
  readonly rgb: Uint8Array;
}

/** Luma per pixel (BT.601), row-major. */
export type Luma = Float32Array;

export function lumaOf(frame: PixelFrame): Luma {
  const out = new Float32Array(frame.width * frame.height);
  for (let p = 0; p < out.length; p++) {
    const r = frame.rgb[p * 3] ?? 0;
    const g = frame.rgb[p * 3 + 1] ?? 0;
    const b = frame.rgb[p * 3 + 2] ?? 0;
    out[p] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return out;
}

/** A rectangle in pixels, end-exclusive. */
export interface Rect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

export interface Plane {
  readonly width: number;
  readonly height: number;
  readonly luma: Luma;
}

export function rowMeans(plane: Plane): number[] {
  const out: number[] = [];
  for (let y = 0; y < plane.height; y++) {
    let sum = 0;
    for (let x = 0; x < plane.width; x++) sum += plane.luma[y * plane.width + x] ?? 0;
    out.push(sum / Math.max(1, plane.width));
  }
  return out;
}

export function columnMeans(plane: Plane): number[] {
  const out = new Array<number>(plane.width).fill(0);
  for (let y = 0; y < plane.height; y++) {
    for (let x = 0; x < plane.width; x++) {
      out[x] = (out[x] ?? 0) + (plane.luma[y * plane.width + x] ?? 0) / plane.height;
    }
  }
  return out;
}

/** Mean absolute luma change between two planes of one size, inside `rect`. */
export function meanDiff(a: Plane, b: Plane, rect: Rect): number {
  let sum = 0;
  let n = 0;
  for (let y = rect.y0; y < rect.y1; y++) {
    for (let x = rect.x0; x < rect.x1; x++) {
      const k = y * a.width + x;
      sum += Math.abs((a.luma[k] ?? 0) - (b.luma[k] ?? 0));
      n += 1;
    }
  }
  return n === 0 ? 0 : sum / n;
}

/** Standard deviation of luma inside `rect`: flat areas (sky, black) have none. */
export function spread(plane: Plane, rect: Rect): number {
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = rect.y0; y < rect.y1; y++) {
    for (let x = rect.x0; x < rect.x1; x++) {
      const v = plane.luma[y * plane.width + x] ?? 0;
      sum += v;
      sq += v * v;
      n += 1;
    }
  }
  if (n === 0) return 0;
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sq / n - mean * mean));
}

const SHARP_STEP = 48;

/** Share of sharp left-right steps in row `y` between x0 and x1: text and tickers are dense with them. */
export function rowEdgeDensity(plane: Plane, y: number, span: { x0: number; x1: number }): number {
  let hits = 0;
  for (let x = Math.max(1, span.x0 + 1); x < span.x1; x++) {
    const k = y * plane.width + x;
    if (Math.abs((plane.luma[k] ?? 0) - (plane.luma[k - 1] ?? 0)) > SHARP_STEP) hits += 1;
  }
  return hits / Math.max(1, span.x1 - span.x0 - 1);
}

/** 16-bin luma histogram distance (0 same, 2 nothing shared): a cut changes it at once. */
export function histogramDistance(a: Plane, b: Plane): number {
  const bins = (p: Plane) => {
    const h = new Array<number>(16).fill(0);
    for (const v of p.luma) {
      const bin = Math.min(15, Math.floor(v / 16));
      h[bin] = (h[bin] ?? 0) + 1;
    }
    return h.map((c) => c / Math.max(1, p.luma.length));
  };
  const ha = bins(a);
  const hb = bins(b);
  return ha.reduce((sum, v, k) => sum + Math.abs(v - (hb[k] ?? 0)), 0);
}

/** Centre of gradient energy across x, 0..1 within `rect`: where the detail (the subject) is. */
export function detailCentreX(plane: Plane, rect: Rect): number {
  let weighted = 0;
  let total = 0;
  for (let y = rect.y0; y < rect.y1; y++) {
    for (let x = Math.max(rect.x0, 1); x < rect.x1; x++) {
      const k = y * plane.width + x;
      const g = Math.abs((plane.luma[k] ?? 0) - (plane.luma[k - 1] ?? 0));
      weighted += g * (x - rect.x0);
      total += g;
    }
  }
  const span = Math.max(1, rect.x1 - rect.x0);
  return total === 0 ? 0.5 : weighted / total / span;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}
