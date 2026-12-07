import type { FrameRate } from '@reelsmith/schema';
import type { MaskSize } from './mask-geometry.js';

export const MASK_FILE = 'person-mask.mkv';
/** Decision D1 (0005): the only level that is both fast enough and clean. */
export const MASK_QUALITY = 'balanced';

export interface MaskCommandInput {
  readonly input: string;
  readonly output: string;
  readonly frameRate: FrameRate;
  readonly size: MaskSize;
  /** Frames on the clip grid (expectedMaskFrames); decoding stops there. */
  readonly frames: number;
}

export interface MaskArgs {
  /** ffmpeg: first video stream → upright BGRA frames on the clip grid, at mask size. */
  readonly decode: readonly string[];
  /** reelsmith-vision: BGRA in, gray8 masks out, same size. */
  readonly segment: readonly string[];
  /** ffmpeg: gray8 frames → FFV1 mkv on the same grid. */
  readonly encode: readonly string[];
}

const rateOf = (rate: FrameRate) => `${String(rate.num)}/${String(rate.den)}`;
const sizeOf = (size: MaskSize) => `${String(size.width)}x${String(size.height)}`;

/**
 * Arguments for the three processes of the mask pipeline. ffmpeg applies the display rotation
 * itself (autorotate), so frames reach the helper upright; the fps filter snaps variable-rate
 * clips onto the grid, giving one mask per frame of media.frameRate. Decoding stops at the
 * grid's frame count: a clip whose last frame outlasts the container duration would otherwise
 * give extra frames (stopping the decoder, not the encoder, lets the helper end cleanly).
 */
export function maskArgs({ input, output, frameRate, size, frames }: MaskCommandInput): MaskArgs {
  const scale = `scale=${String(size.width)}:${String(size.height)}:flags=bilinear`;
  return {
    decode: [
      ...['-v', 'error', '-nostdin', '-i', input, '-map', '0:v:0'],
      ...['-vf', `fps=${rateOf(frameRate)},${scale}`, '-frames:v', String(frames)],
      ...['-pix_fmt', 'bgra', '-f', 'rawvideo', '-'],
    ],
    segment: [
      ...['segment', '--in-size', sizeOf(size), '--out-size', sizeOf(size)],
      ...['--quality', MASK_QUALITY],
    ],
    encode: [
      ...['-v', 'error', '-nostdin', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray'],
      ...['-s', sizeOf(size), '-r', rateOf(frameRate), '-i', '-'],
      ...['-c:v', 'ffv1', '-pix_fmt', 'gray', output],
    ],
  };
}

/** ffprobe arguments that decode the whole mask and print its frame count. */
export function countFramesArgs(path: string): string[] {
  return [
    ...['-v', 'error', '-count_frames', '-select_streams', 'v:0'],
    ...['-show_entries', 'stream=nb_read_frames,width,height', '-of', 'json', path],
  ];
}
