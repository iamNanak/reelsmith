import type { CanvasSize, VizSpec } from '@reelsmith/schema';

export type VizLayout = VizSpec['layout'];

/** An axis-aligned box in canvas pixels. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Margins {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/**
 * Margins as fractions of the frame. Tall frames (9:16) keep clear of the caption band and app
 * buttons: nothing in the bottom 20% or right 12%. Wider frames have less platform UI.
 */
const TALL: Margins = { top: 0.08, right: 0.12, bottom: 0.2, left: 0.06 };
const PORTRAIT: Margins = { top: 0.06, right: 0.08, bottom: 0.14, left: 0.06 };
const WIDE: Margins = { top: 0.07, right: 0.06, bottom: 0.12, left: 0.06 };

function marginsFor(size: CanvasSize): Margins {
  const aspect = size.width / size.height;
  if (aspect < 0.7) return TALL;
  if (aspect < 1.2) return PORTRAIT;
  return WIDE;
}

/** The part of the frame a visual may use at all. */
export function safeBox(size: CanvasSize): Box {
  const m = marginsFor(size);
  const x = Math.round(size.width * m.left);
  const y = Math.round(size.height * m.top);
  return {
    x,
    y,
    width: Math.round(size.width * (1 - m.right)) - x,
    height: Math.round(size.height * (1 - m.bottom)) - y,
  };
}

/** Smallest text size allowed: 4% of the frame height. */
export function minTextPx(size: CanvasSize): number {
  return Math.ceil(size.height * 0.04);
}

/** Preferred label size: wide frames are watched smaller, so labels go 30% over the minimum. */
export function bodyTextPx(size: CanvasSize): number {
  const min = minTextPx(size);
  return size.width > size.height ? Math.round(min * 1.3) : min;
}

/** Share of the safe box each placement uses, measured from its top or bottom. */
const LOWER_PLATE_SHARE = 0.42;
const BEHIND_SPEAKER_SHARE = 0.62;

/** Where the plate behind a lower-plate visual sits, or undefined for the other layouts. */
export function plateBox(layout: VizLayout, size: CanvasSize): Box | undefined {
  if (layout !== 'lower-plate') return undefined;
  const safe = safeBox(size);
  const height = Math.round(safe.height * LOWER_PLATE_SHARE);
  return { x: safe.x, y: safe.y + safe.height - height, width: safe.width, height };
}

/** The box a template lays its content out in, for a placement mode. */
export function contentBox(layout: VizLayout, size: CanvasSize): Box {
  const safe = safeBox(size);
  const plate = plateBox(layout, size);
  if (plate !== undefined) return insetBox(plate, Math.round(minTextPx(size) * 0.6));
  if (layout === 'behind-speaker') {
    return { ...safe, height: Math.round(safe.height * BEHIND_SPEAKER_SHARE) };
  }
  return safe;
}

export function insetBox(box: Box, by: number): Box {
  return {
    x: box.x + by,
    y: box.y + by,
    width: Math.max(0, box.width - 2 * by),
    height: Math.max(0, box.height - 2 * by),
  };
}

/** True when `inner` lies inside `outer` (a 1 px tolerance for rounding). */
export function boxContains(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1
  );
}
