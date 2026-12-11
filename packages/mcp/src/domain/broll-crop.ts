import type { CropRegion } from './broll-research.js';

/** The house B-roll box for wide footage: about 4:3 at the full 1080 width, on white. */
export const WIDE_BOX: readonly [number, number] = [1080, 810];
/** Tall footage fills the frame. */
const TALL_BOX: readonly [number, number] = [1080, 1920];

export const FULL_REGION: CropRegion = { x0: 0, x1: 1, y0: 0, y1: 1 };

export interface CropBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Output width over crop width: how much the source is blown up. */
  readonly scale: number;
}

/** Wide footage stays wide (a 4:3 crop on white), tall footage fills the frame. */
export function boxFor(width: number, height: number): readonly [number, number] {
  return width > height ? WIDE_BOX : TALL_BOX;
}

/** The source size the crop is cut from: the high-res download, at the proxy's shape. */
export function sourceSizeAt(
  proxy: { readonly width: number; readonly height: number },
  height: number | undefined,
): { width: number; height: number } {
  if (height === undefined || proxy.height === 0) return { ...proxy };
  return { width: Math.round((proxy.width * height) / proxy.height), height };
}

/**
 * The largest crop of the box's shape inside the region, centred on `cx` where it can be, and
 * the scale it is blown up by to fill the box.
 */
export function cropBox(req: {
  readonly source: { readonly width: number; readonly height: number };
  readonly region: CropRegion;
  readonly box: readonly [number, number];
  readonly cx: number;
}): CropBox {
  const { source, region, box, cx } = req;
  const [ow, oh] = box;
  const regionW = (region.x1 - region.x0) * source.width;
  const regionH = (region.y1 - region.y0) * source.height;
  let height = regionH;
  let width = (height * ow) / oh;
  if (width > regionW) {
    width = regionW;
    height = (width * oh) / ow;
  }
  const left = region.x0 * source.width;
  const x = Math.min(Math.max(cx * source.width - width / 2, left), left + regionW - width);
  const y = region.y0 * source.height + (regionH - height) / 2;
  return { x, y, width, height, scale: width > 0 ? ow / width : Number.POSITIVE_INFINITY };
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
