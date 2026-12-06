import type { FrameRate } from '@reelsmith/schema';
import { SAMPLE_RATE } from './rational.js';

/**
 * Video encoders the engine may use. Only permissively licensed paths: OS hardware
 * encoders and OpenH264 as a fallback. There is deliberately no x264/x265 member (GPL).
 * Phase 1 ships the macOS one; the others are listed for the Windows/Linux phases.
 */
export const ENCODER_IDS = [
  'h264_videotoolbox',
  'h264_mf',
  'h264_nvenc',
  'h264_qsv',
  'libopenh264',
] as const;

export type EncoderId = (typeof ENCODER_IDS)[number];

const GOP_SECONDS = 2;

/**
 * Apple VideoToolbox H.264: High profile, level 4.2 (enough for 1080×1920 at 60 fps),
 * 10 Mb/s VBR capped at 14 Mb/s, a keyframe every 2 s, constant frame rate on the exact
 * fractional grid, BT.709 tags. `-allow_sw 0` fails instead of silently using Apple's
 * slow software encoder.
 */
export function videoToolboxH264(rate: FrameRate): string[] {
  const gop = Math.round((GOP_SECONDS * rate.num) / rate.den);
  return [
    ...['-c:v', 'h264_videotoolbox', '-allow_sw', '0'],
    ...['-profile:v', 'high', '-level', '4.2'],
    ...['-b:v', '10M', '-maxrate', '14M', '-bufsize', '28M'],
    ...['-g', String(gop), '-r', `${String(rate.num)}/${String(rate.den)}`, '-fps_mode', 'cfr'],
    ...['-pix_fmt', 'yuv420p', '-color_range', 'tv'],
    ...['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
  ];
}

/** AAC through Apple AudioToolbox: better quality than ffmpeg's built-in AAC at 192k. */
export function aacArgs(): string[] {
  return ['-c:a', 'aac_at', '-b:a', '192k', '-ar', String(SAMPLE_RATE), '-ac', '2'];
}

/** MP4 with the index (moov) at the front, so phones and browsers start playing at once. */
export function mp4Args(): string[] {
  return ['-movflags', '+faststart', '-f', 'mp4'];
}

export function outputArgs(rate: FrameRate): string[] {
  return [...videoToolboxH264(rate), ...aacArgs(), ...mp4Args()];
}
