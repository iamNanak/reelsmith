import type { FrameRate } from '@reelsmith/schema';
import { edgeChokeFilter, ONNX_EDGE_CHOKE } from './edge-choke.js';
import type { MaskCommandInput } from './mask-commands.js';
import type { MaskSize } from './mask-geometry.js';

/**
 * MediaPipe selfie segmentation (general model) takes 256x256 RGB and returns a 256x256 alpha.
 * MediaPipe itself stretches the frame to that square (no letterbox) and stretches the mask
 * back, so ffmpeg does both: frames go in squashed, masks come out scaled to the mask size.
 */
export const SELFIE_INPUT: MaskSize = { width: 256, height: 256 };

export interface OnnxMaskArgs {
  /** ffmpeg: first video stream → upright RGB24 frames on the clip grid, at the model size. */
  readonly decode: readonly string[];
  /**
   * ffmpeg: gray8 model-size masks → scaled to the mask size → edge choke (edge-choke.ts) →
   * FFV1 mkv on the same grid.
   */
  readonly encode: readonly string[];
}

const rateOf = (rate: FrameRate) => `${String(rate.num)}/${String(rate.den)}`;
const sizeOf = (size: MaskSize) => `${String(size.width)}x${String(size.height)}`;
const scaleTo = (size: MaskSize) =>
  `scale=${String(size.width)}:${String(size.height)}:flags=bilinear`;

/**
 * The two ffmpeg ends of the ONNX mask pipeline. Same grid, frame cap and FFV1 gray output as
 * the Apple Vision pipeline (maskArgs), so `person-mask.mkv` is the same format either way.
 */
export function onnxMaskArgs(
  input: MaskCommandInput,
  model: MaskSize = SELFIE_INPUT,
): OnnxMaskArgs {
  const { frameRate, size, frames } = input;
  return {
    decode: [
      ...['-v', 'error', '-nostdin', '-i', input.input, '-map', '0:v:0'],
      ...['-vf', `fps=${rateOf(frameRate)},${scaleTo(model)}`, '-frames:v', String(frames)],
      ...['-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'],
    ],
    encode: [
      ...['-v', 'error', '-nostdin', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray'],
      ...['-s', sizeOf(model), '-r', rateOf(frameRate), '-i', '-'],
      ...['-vf', `${scaleTo(size)},${edgeChokeFilter(ONNX_EDGE_CHOKE)}`],
      ...['-c:v', 'ffv1', '-pix_fmt', 'gray', input.output],
    ],
  };
}
