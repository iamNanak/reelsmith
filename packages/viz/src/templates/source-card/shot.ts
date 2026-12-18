import type { ImageCover } from '../../domain/display-list.js';
import { easedProgress } from '../../domain/motion.js';
import { coverFor, fitZoom, type Frame } from './camera.js';
import type { FractionBox, Quote } from './slots.schema.js';
import type { Sweep } from './sweep.js';

/** The camera moves from one quote to the next over this long, from the next one's sweep start. */
const PAN_MS = 500;
/** The opening push starts this far out from the first quote's fit zoom. */
const PUSH_FROM = 0.85;
/** Nothing marked: the top of the page, full width. */
const PAGE_TOP: FractionBox = { x: 0, y: 0, width: 1, height: 0 };

interface Aim {
  readonly focus: { x: number; y: number };
  readonly zoom: number;
}

/** The smallest box around all of `boxes`. */
function union(boxes: readonly FractionBox[]): FractionBox {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: right - x, height: bottom - y };
}

/** Each quote's region; a quote without boxes keeps the one before it, the first the page top. */
function regions(quotes: readonly Quote[]): FractionBox[] {
  const out: FractionBox[] = [];
  for (const quote of quotes) {
    const boxes = quote.boxes ?? [];
    out.push(boxes.length > 0 ? union(boxes) : (out.at(-1) ?? PAGE_TOP));
  }
  return out;
}

/** Where the camera rests for each quote: the region's centre at its fit zoom. */
export function quoteAims(frame: Frame, quotes: readonly Quote[]): Aim[] {
  return regions(quotes).map((region) => ({
    focus: { x: region.x + region.width / 2, y: region.y + region.height / 2 },
    zoom: fitZoom(frame.card, frame.image, region),
  }));
}

/** Ease-in-out (smoothstep) progress from `fromMs` to `toMs`: monotonic, no overshoot. */
function slowPush(localMs: number, fromMs: number, toMs: number): number {
  if (toMs <= fromMs) return localMs >= toMs ? 1 : 0;
  const t = Math.min(1, Math.max(0, (localMs - fromMs) / (toMs - fromMs)));
  return t * t * (3 - 2 * t);
}

function between(from: Aim, to: Aim, p: number): Aim {
  return {
    focus: {
      x: from.focus.x + (to.focus.x - from.focus.x) * p,
      y: from.focus.y + (to.focus.y - from.focus.y) * p,
    },
    zoom: from.zoom + (to.zoom - from.zoom) * p,
  };
}

/** The latest quote after the first whose sweep has started, or 0. */
function currentQuote(sweeps: readonly Sweep[], localMs: number): number {
  let current = 0;
  sweeps.forEach((sweep, k) => {
    if (k > 0 && sweep.startMs <= localMs) current = k;
  });
  return current;
}

/**
 * The camera at `localMs`: a slow push onto the first quote until its sweep starts, then a pan
 * to each later quote as its sweep starts.
 */
export function coverAt(
  frame: Frame,
  path: { aims: Aim[]; sweeps: Sweep[] },
  localMs: number,
): ImageCover {
  const { aims, sweeps } = path;
  const k = currentQuote(sweeps, localMs);
  const to = aims[k] ?? { focus: { x: 0.5, y: 0 }, zoom: 1 };
  if (k === 0) {
    const from = { ...to, zoom: Math.max(1, PUSH_FROM * to.zoom) };
    const aim = between(from, to, slowPush(localMs, 0, sweeps[0]?.startMs ?? 0));
    return coverFor(frame, aim.focus, aim.zoom);
  }
  const start = sweeps[k]?.startMs ?? 0;
  const aim = between(aims[k - 1] ?? to, to, easedProgress(localMs, start, start + PAN_MS));
  return coverFor(frame, aim.focus, aim.zoom);
}
