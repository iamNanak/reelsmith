/** Conversions between raw ffmpeg frames and model tensors. Pure; no runtime involved. */

/** RGB24 (interleaved) → planar NCHW floats in 0–1, as the selfie segmenter expects. */
export function rgbToPlanar(rgb: Uint8Array): Float32Array {
  const pixels = Math.floor(rgb.length / 3);
  const out = new Float32Array(pixels * 3);
  for (let i = 0; i < pixels; i += 1) {
    out[i] = (rgb[i * 3] ?? 0) / 255;
    out[pixels + i] = (rgb[i * 3 + 1] ?? 0) / 255;
    out[2 * pixels + i] = (rgb[i * 3 + 2] ?? 0) / 255;
  }
  return out;
}

/** RGB24 (interleaved) → NHWC floats in −1…1, as MediaPipe's face detector expects. */
export function rgbToSigned(rgb: Uint8Array): Float32Array {
  const out = new Float32Array(rgb.length);
  for (let i = 0; i < rgb.length; i += 1) out[i] = (rgb[i] ?? 0) / 127.5 - 1;
  return out;
}

/** Person probabilities (0–1) → gray8, clamped and rounded. */
export function alphasToGray(alphas: Float32Array): Uint8Array {
  const out = new Uint8Array(alphas.length);
  for (let i = 0; i < alphas.length; i += 1) {
    const value = alphas[i] ?? 0;
    out[i] = Math.round(Math.min(1, Math.max(0, value)) * 255);
  }
  return out;
}

/** RGB24 (interleaved) → planar NCHW floats in 0–255, as the long-range face detector expects. */
export function rgbToPlanarBytes(rgb: Uint8Array): Float32Array {
  const unit = rgbToPlanar(rgb);
  return unit.map((value) => value * 255);
}
