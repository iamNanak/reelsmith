// Time ↔ pixel maths for the timeline: zoom around a point and rubber-banding at the ends.

export const MIN_PX_PER_SECOND = 24;
export const MAX_PX_PER_SECOND = 1200;

export function msToPx(ms: number, pxPerMs: number): number {
  return ms * pxPerMs;
}

export function pxToMs(px: number, pxPerMs: number): number {
  return px / pxPerMs;
}

export function clampPxPerMs(pxPerMs: number): number {
  return Math.min(MAX_PX_PER_SECOND, Math.max(MIN_PX_PER_SECOND, pxPerMs * 1000)) / 1000;
}

/** Fits the whole clip in the visible width. */
export function fitPxPerMs(durationMs: number, widthPx: number): number {
  if (durationMs <= 0 || widthPx <= 0) return clampPxPerMs(0.1);
  return clampPxPerMs(widthPx / durationMs);
}

export interface ZoomView {
  readonly pxPerMs: number;
  readonly scrollLeft: number;
}

/** Zooms by `factor` keeping the time under `anchorPx` (relative to the viewport) still. */
export function zoomAround(view: ZoomView, req: { factor: number; anchorPx: number }): ZoomView {
  const anchorMs = pxToMs(view.scrollLeft + req.anchorPx, view.pxPerMs);
  const pxPerMs = clampPxPerMs(view.pxPerMs * req.factor);
  return { pxPerMs, scrollLeft: Math.max(0, msToPx(anchorMs, pxPerMs) - req.anchorPx) };
}

/**
 * Where a button or key zoom anchors, in viewport px: on the playhead while it is on screen, so
 * it stays in view; otherwise the centre of the view.
 */
export function zoomAnchorPx(req: {
  playheadMs: number;
  pxPerMs: number;
  scrollLeft: number;
  widthPx: number;
}): number {
  const px = msToPx(req.playheadMs, req.pxPerMs) - req.scrollLeft;
  return px >= 0 && px <= req.widthPx ? px : req.widthPx / 2;
}

/**
 * Apple's rubber-band curve: the further past the edge, the less it moves; never more than
 * `dimension`. `overshoot` is how far the pointer went past the end, in px (sign kept).
 */
export function rubberBand(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  const x = Math.abs(overshoot);
  const banded = (1 - 1 / ((x * constant) / dimension + 1)) * dimension;
  return Math.sign(overshoot) * banded;
}

/** Ruler tick spacing (ms) that keeps labels at least `minGapPx` apart. */
export function tickStepMs(pxPerMs: number, minGapPx = 64): number {
  const steps = [100, 250, 500, 1000, 2000, 5000, 10_000, 30_000, 60_000];
  return steps.find((step) => step * pxPerMs >= minGapPx) ?? 60_000;
}

/** `m:ss.cc` with tabular-friendly fixed widths. */
export function formatTimecode(ms: number): string {
  const safe = Math.max(0, ms);
  const minutes = Math.floor(safe / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const hundredths = Math.floor((safe % 1000) / 10);
  return `${String(minutes)}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}
