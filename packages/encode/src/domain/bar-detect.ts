import type { Size } from './cover-fit.js';

/**
 * Letterbox / pillarbox detection: a landscape picture inside a vertical file (or the other way
 * round) on flat white or black bars. Pure: it reads small gray sample frames and returns where
 * the real picture sits, in display pixels, or undefined when the clip fills its frame.
 */
export interface GrayFrame {
  readonly width: number;
  readonly height: number;
  /** One byte of luma per pixel, row by row. */
  readonly data: Uint8Array;
}

/** The real picture inside the display frame: even pixels, never larger than the frame. */
export interface Band {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Insets {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

type Side = keyof Insets;

const SIDES: readonly Side[] = ['top', 'bottom', 'left', 'right'];
/** A bar is near-black or near-white; anything between is picture. */
const BLACK_MAX = 40;
const WHITE_MIN = 210;
/** How far a bar pixel may stray from the bar's own level (noise, compression). */
const BAR_SPREAD = 14;
/** Each side's bar must cover this share of the frame to count (a 1-row encoder border does not). */
const MIN_SIDE = 0.02;
/** The picture left over must be at least this share of each axis, or the frame is all bar. */
const MIN_PICTURE = 0.2;
/** Insets within this share of the axis count as the same bar across frames. */
const AGREE = 0.02;
/** This share of the usable frames must agree on a side before it is trusted. */
const STABLE = 0.6;
/** At least this many sample frames must be usable. */
const MIN_FRAMES = 3;

interface Line {
  readonly start: number;
  readonly step: number;
  readonly count: number;
}

/** Pixel offsets of row/column `k` counted in from `side`. */
function lineAt(frame: GrayFrame, side: Side, k: number): Line {
  const { width: w, height: h } = frame;
  if (side === 'top') return { start: k * w, step: 1, count: w };
  if (side === 'bottom') return { start: (h - 1 - k) * w, step: 1, count: w };
  if (side === 'left') return { start: k, step: w, count: h };
  return { start: w - 1 - k, step: w, count: h };
}

/** The line's level when every pixel sits within BAR_SPREAD of a bar level, else undefined. */
function barLevel(frame: GrayFrame, line: Line, level?: number): number | undefined {
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < line.count; i += 1) {
    const v = frame.data[line.start + i * line.step] ?? 0;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const mid = (lo + hi) / 2;
  if (hi - lo > BAR_SPREAD) return undefined;
  if (level !== undefined) return Math.abs(mid - level) <= BAR_SPREAD ? level : undefined;
  return mid <= BLACK_MAX || mid >= WHITE_MIN ? mid : undefined;
}

/** How many lines in from `side` are flat bar of the outermost line's level. */
function sideInset(frame: GrayFrame, side: Side): number {
  const limit = side === 'top' || side === 'bottom' ? frame.height : frame.width;
  const level = barLevel(frame, lineAt(frame, side, 0));
  if (level === undefined) return 0;
  let k = 1;
  while (k < limit && barLevel(frame, lineAt(frame, side, k), level) !== undefined) k += 1;
  return k;
}

/** One frame's bars, or undefined when the frame is (nearly) all bar: a fade, a flat shot. */
export function frameInsets(frame: GrayFrame): Insets | undefined {
  const [top, bottom, left, right] = SIDES.map((side) => sideInset(frame, side)) as [
    number,
    number,
    number,
    number,
  ];
  const pictureH = frame.height - top - bottom;
  const pictureW = frame.width - left - right;
  if (pictureH < frame.height * MIN_PICTURE || pictureW < frame.width * MIN_PICTURE) {
    return undefined;
  }
  return { top, bottom, left, right };
}

function median(sorted: readonly number[]): number {
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/**
 * The side's inset the frames agree on: the smallest inset close to the median, so a dark or
 * bright picture edge in a few frames never crops real picture. 0 when they do not agree.
 */
function stableInset(values: readonly number[], axis: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = median(sorted);
  const close = sorted.filter((v) => Math.abs(v - mid) <= Math.max(2, axis * AGREE));
  if (close.length < values.length * STABLE) return 0;
  const inset = close[0] ?? 0;
  return inset >= axis * MIN_SIDE ? inset : 0;
}

/** Bars count on an axis only in pairs: a white sky alone at the top is not a letterbox. */
function paired(a: number, b: number): readonly [number, number] {
  return a > 0 && b > 0 ? [a, b] : [0, 0];
}

function agreedInsets(insets: readonly Insets[], sample: Size): Insets {
  const at = (side: Side, axis: number) =>
    stableInset(
      insets.map((i) => i[side]),
      axis,
    );
  const [top, bottom] = paired(at('top', sample.height), at('bottom', sample.height));
  const [left, right] = paired(at('left', sample.width), at('right', sample.width));
  return { top, bottom, left, right };
}

const evenUp = (v: number): number => 2 * Math.ceil(v / 2);
const evenDown = (v: number): number => 2 * Math.floor(v / 2);

/**
 * Sample insets → the band in display pixels. Each barred edge moves one more sample pixel
 * inward: the scaled-down edge line blends bar and picture.
 */
function toBand(insets: Insets, sample: Size, display: Size): Band {
  const sx = display.width / sample.width;
  const sy = display.height / sample.height;
  const inward = (v: number): number => (v > 0 ? v + 1 : 0);
  const x = evenUp(inward(insets.left) * sx);
  const y = evenUp(inward(insets.top) * sy);
  const right = evenDown(display.width - inward(insets.right) * sx);
  const bottom = evenDown(display.height - inward(insets.bottom) * sy);
  return { x, y, width: right - x, height: bottom - y };
}

/**
 * Where the picture sits when every usable sample frame shows the same bars on two opposite
 * sides; undefined for a clip that fills its frame (the render then stays exactly as before).
 */
export function detectBand(frames: readonly GrayFrame[], display: Size): Band | undefined {
  const first = frames[0];
  if (first === undefined) return undefined;
  const sample = { width: first.width, height: first.height };
  const insets = frames.flatMap((frame) => frameInsets(frame) ?? []);
  if (insets.length < Math.max(MIN_FRAMES, frames.length / 2)) return undefined;
  const agreed = agreedInsets(insets, sample);
  if (agreed.top + agreed.bottom + agreed.left + agreed.right === 0) return undefined;
  return toBand(agreed, sample, display);
}
