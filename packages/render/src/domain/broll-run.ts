import { BROLL_MIN_HOLD_MS } from '@reelsmith/schema';
import type { Rect, Size } from './geometry.js';

/**
 * A run: one B-roll item showing its pictures one at a time (a split-top whose top picture
 * changes, or a full-width sequence), and the trims that keep each picture sharp.
 */

export interface RunTiming {
  /** How long the first picture holds. */
  readonly firstMs: number;
  /** How long each later picture holds. */
  readonly holdMs: number;
}

/**
 * The holds of `count` pictures over `windowMs`: `holdMs` when given, else an even share. The
 * first may be cut to `firstMaxMs` (the opening must change by 2 s), the rest then share what
 * is left. No hold drops below BROLL_MIN_HOLD_MS; pictures past the window are not shown.
 */
export function runTiming(input: {
  readonly count: number;
  readonly windowMs: number;
  readonly holdMs?: number;
  readonly firstMaxMs?: number;
}): RunTiming {
  const { count, windowMs } = input;
  const even = input.holdMs ?? windowMs / Math.max(1, count);
  const firstMs = Math.max(BROLL_MIN_HOLD_MS, Math.min(even, input.firstMaxMs ?? even));
  const rest = input.holdMs ?? (windowMs - firstMs) / Math.max(1, count - 1);
  return { firstMs, holdMs: Math.max(BROLL_MIN_HOLD_MS, rest) };
}

/** Which picture shows `elapsedMs` into the window; the last one stays to the end. */
export function runIndexAt(timing: RunTiming, count: number, elapsedMs: number): number {
  if (count <= 1 || elapsedMs < timing.firstMs) return 0;
  const later = 1 + Math.floor((elapsedMs - timing.firstMs) / timing.holdMs);
  return Math.min(count - 1, later);
}

/** Pixels this dark on every sampled point make a bar row or column. */
const BAR_LEVEL = 24;
/** Points sampled across each row or column: enough to see a logo or title in a bar. */
const SAMPLES = 32;

interface Pixels extends Size {
  readonly data: Uint8Array;
}

function dark(image: Pixels, x: number, y: number): boolean {
  const at = (y * image.width + x) * 4;
  const d = image.data;
  return Math.max(d[at] ?? 0, d[at + 1] ?? 0, d[at + 2] ?? 0) <= BAR_LEVEL;
}

function lineIsBar(image: Pixels, line: { index: number; across: 'row' | 'column' }): boolean {
  const length = line.across === 'row' ? image.width : image.height;
  const step = Math.max(1, Math.floor(length / SAMPLES));
  for (let t = 0; t < length; t += step) {
    const isDark = line.across === 'row' ? dark(image, t, line.index) : dark(image, line.index, t);
    if (!isDark) return false;
  }
  return true;
}

/** How many bar lines run in from one edge, stopping before the middle. */
function barsFrom(image: Pixels, edge: { across: 'row' | 'column'; reverse: boolean }): number {
  const length = edge.across === 'row' ? image.height : image.width;
  let n = 0;
  while (n < length / 2) {
    const index = edge.reverse ? length - 1 - n : n;
    if (!lineIsBar(image, { index, across: edge.across })) break;
    n++;
  }
  return n;
}

/** The picture without its black letterbox or pillarbox bars; the whole picture if none. */
export function letterboxTrim(image: Pixels): Rect {
  const top = barsFrom(image, { across: 'row', reverse: false });
  const bottom = barsFrom(image, { across: 'row', reverse: true });
  const left = barsFrom(image, { across: 'column', reverse: false });
  const right = barsFrom(image, { across: 'column', reverse: true });
  const width = image.width - left - right;
  const height = image.height - top - bottom;
  if (width <= 0 || height <= 0) return { x: 0, y: 0, width: image.width, height: image.height };
  return { x: left, y: top, width, height };
}

/** Where a sequence picture's middle sits in its area: a little high, clear of the captions. */
const SEQUENCE_MIDDLE = 0.45;

/**
 * A sequence picture: as wide as the area, never blown up past `maxScale`, never taller than
 * the area, centred across and a little above the middle.
 */
export function fullWidthRect(area: Rect, picture: Size, maxScale: number): Rect {
  const scale = Math.min(area.width / picture.width, area.height / picture.height, maxScale);
  const width = Math.round(picture.width * scale);
  const height = Math.round(picture.height * scale);
  const x = area.x + Math.round((area.width - width) / 2);
  const centred = area.y + area.height * SEQUENCE_MIDDLE - height / 2;
  const y = Math.round(Math.min(Math.max(area.y, centred), area.y + area.height - height));
  return { x, y, width, height };
}
