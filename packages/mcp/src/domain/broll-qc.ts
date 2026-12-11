import type { CropRegion } from './broll-research.js';
import {
  columnMeans,
  detailCentreX,
  histogramDistance,
  lumaOf,
  meanDiff,
  median,
  type PixelFrame,
  type Plane,
  type Rect,
  rowEdgeDensity,
  rowMeans,
  spread,
} from './broll-qc-pixels.js';

/** Frames of one window: its first, just after it, the middle, just before the end, the last. */
export interface QcSamples {
  readonly first: PixelFrame;
  readonly afterFirst: PixelFrame;
  readonly mid: PixelFrame;
  readonly beforeLast: PixelFrame;
  readonly last: PixelFrame;
}

export interface PixelFindings {
  /** The region after letterbox, burned text, banners and corner bugs are trimmed off. */
  readonly region: CropRegion;
  /** Fixes applied, in plain words. */
  readonly trims: readonly string[];
  readonly cutAtStart: boolean;
  readonly cutAtEnd: boolean;
  /** Frames 0, mid and last are not one shot. */
  readonly cutInside: boolean;
  /** Where the detail sits across the region, 0..1; far from 0.5 hints an off-centre subject. */
  readonly detailX: number;
}

const BLACK = 16;
const MARGIN = 0.004;
const CUT_HISTOGRAM = 0.5;
const CUT_DIFF = 30;
const MOVING = 6;
const STILL = 1;
const MIN_TEXT_DENSITY = 0.06;
/** Captions sit in the lower third of a frame, titles and tickers near the top. */
const BOTTOM_ZONE = 0.35;
const TOP_ZONE = 0.15;

const plane = (f: PixelFrame): Plane => ({ width: f.width, height: f.height, luma: lumaOf(f) });

function litSpan(means: readonly number[][]): [number, number] | undefined {
  const n = means[0]?.length ?? 0;
  const lit = Array.from(
    { length: n },
    (_, k) => Math.max(...means.map((m) => m[k] ?? 0)) >= BLACK,
  );
  const start = lit.indexOf(true);
  if (start < 0) return undefined;
  return [start, n - lit.slice().reverse().indexOf(true)];
}

function trimTo(range: [number, number], span: [number, number], size: number) {
  const [lo, hi] = range;
  return {
    lo: span[0] > 0 ? Math.max(lo, span[0] / size + MARGIN) : lo,
    hi: span[1] < size ? Math.min(hi, span[1] / size - MARGIN) : hi,
  };
}

/** Black bars on any side, found on frames 0, mid and last. */
function letterbox(planes: readonly Plane[], region: CropRegion): CropRegion {
  const p = planes[0];
  if (p === undefined) return region;
  const rows = litSpan(planes.map(rowMeans));
  const cols = litSpan(planes.map(columnMeans));
  if (rows === undefined || cols === undefined) return region;
  const y = trimTo([region.y0, region.y1], rows, p.height);
  const x = trimTo([region.x0, region.x1], cols, p.width);
  return { x0: x.lo, x1: x.hi, y0: y.lo, y1: y.hi };
}

function pixelRect(p: Plane, r: CropRegion): Rect {
  return {
    x0: Math.round(r.x0 * p.width),
    x1: Math.round(r.x1 * p.width),
    y0: Math.round(r.y0 * p.height),
    y1: Math.round(r.y1 * p.height),
  };
}

function rowMotion(planes: readonly Plane[], rect: Rect, y: number): number {
  const row = { ...rect, y0: y, y1: y + 1 };
  const [a, b, c] = planes;
  if (a === undefined || b === undefined || c === undefined) return 0;
  return (meanDiff(a, b, row) + meanDiff(b, c, row)) / 2;
}

/** A row of burned text (dense sharp steps) or a still banner over moving footage. */
function overlayRow(
  planes: readonly Plane[],
  rect: Rect,
  base: { density: number; motion: number },
) {
  return (y: number): boolean => {
    const texty = planes.some(
      (p) => rowEdgeDensity(p, y, rect) > Math.max(MIN_TEXT_DENSITY, base.density * 3),
    );
    const first = planes[0];
    const banner =
      base.motion > MOVING &&
      first !== undefined &&
      rowMotion(planes, rect, y) < STILL &&
      spread(first, { ...rect, y0: y, y1: y + 1 }) > 12;
    return texty || banner;
  };
}

function baseline(planes: readonly Plane[], rect: Rect) {
  const h = rect.y1 - rect.y0;
  const mid = Array.from(
    { length: Math.max(1, Math.round(h * 0.2)) },
    (_, k) => rect.y0 + Math.round(h * 0.4) + k,
  );
  const densities = mid.flatMap((y) => planes.map((p) => rowEdgeDensity(p, y, rect)));
  return { density: median(densities), motion: median(mid.map((y) => rowMotion(planes, rect, y))) };
}

function rows(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);
}

/** Burned subtitles, banners and tickers low or high in the frame: trim above or below them. */
function overlayBands(
  planes: readonly Plane[],
  region: CropRegion,
): { region: CropRegion; trims: string[] } {
  const p = planes[0];
  if (p === undefined) return { region, trims: [] };
  const rect = pixelRect(p, region);
  const isOverlay = overlayRow(planes, rect, baseline(planes, rect));
  const trims: string[] = [];
  let { y0, y1 } = region;
  const bottom = rows(Math.max(rect.y0, rect.y1 - Math.round(p.height * BOTTOM_ZONE)), rect.y1);
  const hitBottom = bottom.find((y) => isOverlay(y) && isOverlay(y + 1));
  if (hitBottom !== undefined) {
    y1 = Math.max(y0, (hitBottom - 1) / p.height - MARGIN);
    trims.push(
      `burned text or a banner at y ${(hitBottom / p.height).toFixed(2)}: cropped above it`,
    );
  }
  const top = rows(rect.y0, Math.min(rect.y1, rect.y0 + Math.round(p.height * TOP_ZONE)));
  const hitTop = top.filter((y) => isOverlay(y) && isOverlay(y + 1)).at(-1);
  if (hitTop !== undefined) {
    y0 = Math.min(y1, (hitTop + 2) / p.height + MARGIN);
    trims.push(`burned text or a banner at y ${(hitTop / p.height).toFixed(2)}: cropped below it`);
  }
  return { region: { ...region, y0, y1 }, trims };
}

/** Still, detailed corners over moving footage: a channel bug, logo or HUD. Trimmed off the side. */
function cornerBugs(
  planes: readonly Plane[],
  region: CropRegion,
): { region: CropRegion; trims: string[] } {
  const [a, b, c] = planes;
  if (a === undefined || b === undefined || c === undefined) return { region, trims: [] };
  const r = pixelRect(a, region);
  const bw = Math.round((r.x1 - r.x0) * 0.18);
  const bh = Math.round((r.y1 - r.y0) * 0.15);
  const motion = (rect: Rect) => (meanDiff(a, b, rect) + meanDiff(b, c, rect)) / 2;
  if (motion(r) <= MOVING) return { region, trims: [] };
  const corners = [
    { name: 'top-left', rect: { x0: r.x0, x1: r.x0 + bw, y0: r.y0, y1: r.y0 + bh }, left: true },
    { name: 'top-right', rect: { x0: r.x1 - bw, x1: r.x1, y0: r.y0, y1: r.y0 + bh }, left: false },
    { name: 'bottom-left', rect: { x0: r.x0, x1: r.x0 + bw, y0: r.y1 - bh, y1: r.y1 }, left: true },
    {
      name: 'bottom-right',
      rect: { x0: r.x1 - bw, x1: r.x1, y0: r.y1 - bh, y1: r.y1 },
      left: false,
    },
  ];
  const bugs = corners.filter((k) => motion(k.rect) < STILL && spread(a, k.rect) > 12);
  let { x0, x1 } = region;
  for (const bug of bugs) {
    if (bug.left) x0 = Math.max(x0, bug.rect.x1 / a.width + MARGIN);
    else x1 = Math.min(x1, bug.rect.x0 / a.width - MARGIN);
  }
  return {
    region: { ...region, x0, x1 },
    trims: bugs.map((k) => `still logo or HUD in the ${k.name} corner: trimmed off that side`),
  };
}

function sameRegion(a: CropRegion, b: CropRegion): boolean {
  return a.x0 === b.x0 && a.x1 === b.x1 && a.y0 === b.y0 && a.y1 === b.y1;
}

function isCut(a: Plane, b: Plane): boolean {
  const full = { x0: 0, x1: a.width, y0: 0, y1: a.height };
  return histogramDistance(a, b) > CUT_HISTOGRAM || meanDiff(a, b, full) > CUT_DIFF;
}

/**
 * The pixel half of a window's QC: letterbox bars, burned text and banners, corner bugs, a
 * shot change at either edge, and where the detail sits. The agent's own look covers the rest.
 */
export function pixelQc(samples: QcSamples, start: CropRegion): PixelFindings {
  const first = plane(samples.first);
  const mid = plane(samples.mid);
  const last = plane(samples.last);
  const three = [first, mid, last];
  const boxed = letterbox(three, start);
  const banded = overlayBands(three, boxed);
  const cornered = cornerBugs(three, banded.region);
  const barred = sameRegion(boxed, start) ? [] : ['letterbox bars trimmed'];
  const trims = [...barred, ...banded.trims, ...cornered.trims];
  return {
    region: cornered.region,
    trims,
    cutAtStart: isCut(first, plane(samples.afterFirst)),
    cutAtEnd: isCut(plane(samples.beforeLast), last),
    cutInside: isCut(first, mid) || isCut(mid, last),
    detailX: detailCentreX(mid, pixelRect(mid, cornered.region)),
  };
}
