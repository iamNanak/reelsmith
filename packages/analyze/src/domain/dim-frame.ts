/**
 * A second look for dark frames. MediaPipe selfie segmentation sees no one in the first frames
 * of a fade-in from black (mean luma 4–10 of 255) although the person is visible and Apple
 * Vision masks them (P2-13: talking-head-02, fillers-pauses-01/-02). When the model finds no
 * person in a dim frame, the ONNX masker asks again on a copy brightened by a fixed gain.
 * Pure; no runtime involved.
 */

/** A mask pixel counts as person at 128 or above (alpha 0.5), as in the parity numbers. */
const PERSON = 128;
/** Below this share of person pixels a mask counts as empty. */
export const EMPTY_MASK_SHARE = 0.001;
/** Frames whose 99th-percentile luma is under this are dim enough for a second look. */
export const DIM_P99_LUMA = 128;
/** Gain cap, so a black frame stays black instead of turning noise into a person. */
export const MAX_GAIN = 8;

/** Share (0–1) of a gray mask's pixels at or above the person threshold. */
export function personShare(mask: Uint8Array): number {
  let count = 0;
  for (const value of mask) if (value >= PERSON) count += 1;
  return mask.length === 0 ? 0 : count / mask.length;
}

/** True when a gray mask has (almost) no person in it. */
export function isEmptyMask(mask: Uint8Array): boolean {
  return personShare(mask) < EMPTY_MASK_SHARE;
}

/** 99th-percentile luma (Rec. 601, 0–255) of an interleaved RGB24 frame. */
export function lumaP99(rgb: Uint8Array): number {
  const histogram = new Array<number>(256).fill(0);
  const pixels = Math.floor(rgb.length / 3);
  for (let i = 0; i < pixels; i += 1) {
    const r = rgb[i * 3] ?? 0;
    const g = rgb[i * 3 + 1] ?? 0;
    const b = rgb[i * 3 + 2] ?? 0;
    const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    histogram[luma] = (histogram[luma] ?? 0) + 1;
  }
  let seen = 0;
  for (let luma = 0; luma < 256; luma += 1) {
    seen += histogram[luma] ?? 0;
    if (seen >= 0.99 * pixels) return luma;
  }
  return 255;
}

/**
 * A brightened copy of a dim RGB24 frame (gain so its 99th-percentile luma reaches 255, at most
 * MAX_GAIN), or undefined when the frame is not dim and a second look would see the same thing.
 */
export function brightenDim(rgb: Uint8Array): Uint8Array | undefined {
  const p99 = lumaP99(rgb);
  if (p99 >= DIM_P99_LUMA) return undefined;
  const gain = Math.min(MAX_GAIN, 255 / Math.max(1, p99));
  const out = new Uint8Array(rgb.length);
  for (let i = 0; i < rgb.length; i += 1) out[i] = Math.min(255, Math.round((rgb[i] ?? 0) * gain));
  return out;
}
