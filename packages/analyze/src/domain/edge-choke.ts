/**
 * Edge choke for ONNX person masks. MediaPipe selfie segmentation gives a 256x256 alpha whose
 * edge fades out over several pixels once scaled up to the mask size; that faint outer tail lets
 * old background through as a 1–2 px fringe (dark on the hijab edge in talking-head-01, bright
 * against the window in backlit-02; P2-13). Apple Vision's edges are tighter.
 *
 * The choke is a levels step on the scaled-up mask: alpha at or below `low` becomes 0, at or
 * above `high` becomes 255, and the ramp in between is stretched linearly. That cuts the outer
 * tail, pulling the visible edge inward by about a third of the ramp (1–2 px at the mask size),
 * and keeps a soft ramp of a pixel or two, because the bilinear upscale has already spread the
 * edge over several. A step centred on 128 leaves the half-alpha contour (what IoU counts as
 * person) where the model put it. It runs after scaling, so the edge follows the smooth upscaled
 * contour instead of the model's 256x256 grid (a step before scaling shows that grid as stair
 * steps). Pure; ffmpeg applies it through its `lut` filter (see edgeChokeFilter).
 */

/** Levels on a gray8 mask: `low` and below → 0, `high` and above → 255, linear between. */
export interface EdgeChoke {
  readonly low: number;
  readonly high: number;
}

/**
 * Tuned against Apple Vision on the golden clips: the smallest step that removes the visible
 * fringe (outer edge tail at or near Vision's on every clip, from up to 3x) while mean IoU
 * against Vision moves by at most 0.002 on each clip.
 */
export const ONNX_EDGE_CHOKE: EdgeChoke = { low: 80, high: 176 };

function assertChoke({ low, high }: EdgeChoke): void {
  const valid = Number.isInteger(low) && Number.isInteger(high) && low >= 0 && high <= 255;
  if (!valid || low >= high) {
    const got = `${String(low)}/${String(high)}`;
    throw new RangeError(`Edge choke needs integers 0 <= low < high <= 255, got ${got}`);
  }
}

/** The choked value (0–255) of one gray8 mask value. */
export function edgeChokeLevel(value: number, choke: EdgeChoke): number {
  assertChoke(choke);
  const stretched = Math.round(((value - choke.low) * 255) / (choke.high - choke.low));
  return Math.min(255, Math.max(0, stretched));
}

/**
 * The ffmpeg filter (for a gray8 stream) that maps every value as edgeChokeLevel does. The
 * commas are escaped for a filter chain such as `scale=...,lut=...`.
 */
export function edgeChokeFilter(choke: EdgeChoke): string {
  assertChoke(choke);
  const span = String(choke.high - choke.low);
  return `lut=y=clip(round((val-${String(choke.low)})*255/${span})\\,0\\,255)`;
}
