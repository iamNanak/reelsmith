import type { FrameRate } from '@reelsmith/schema';
import { SAMPLE_RATE } from './rational.js';

/**
 * Video encoders the engine may use. Only permissively licensed paths: OS hardware
 * encoders and OpenH264 as a fallback. There is deliberately no x264/x265 member (GPL).
 * macOS uses VideoToolbox, Windows Media Foundation (then OpenH264), Linux OpenH264.
 */
export const ENCODER_IDS = [
  'h264_videotoolbox',
  'h264_mf',
  'h264_nvenc',
  'h264_qsv',
  'libopenh264',
] as const;

export type EncoderId = (typeof ENCODER_IDS)[number];

/** Apple AudioToolbox AAC on macOS; FFmpeg's own AAC (LGPL) everywhere else. */
export type AudioEncoderId = 'aac_at' | 'aac';

/** The encoders one reel is written with, chosen once per machine by checkToolchain. */
export interface OutputEncoders {
  readonly video: EncoderId;
  readonly audio: AudioEncoderId;
}

const GOP_SECONDS = 2;

/**
 * What every encoder shares: a keyframe every 2 s, constant frame rate on the exact
 * fractional grid, 4:2:0 and BT.709 limited-range tags.
 */
function gridAndColourArgs(rate: FrameRate): string[] {
  const gop = Math.round((GOP_SECONDS * rate.num) / rate.den);
  return [
    ...['-g', String(gop), '-r', `${String(rate.num)}/${String(rate.den)}`, '-fps_mode', 'cfr'],
    ...['-pix_fmt', 'yuv420p', '-color_range', 'tv'],
    ...['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
  ];
}

/** 10 Mb/s average, 14 Mb/s peak (the free-space check assumes this peak). */
const BITRATE_ARGS = ['-b:v', '10M', '-maxrate', '14M', '-bufsize', '28M'];

/**
 * Apple VideoToolbox H.264: High profile, level 4.2 (enough for 1080×1920 at 60 fps),
 * 10 Mb/s VBR capped at 14 Mb/s, a keyframe every 2 s, constant frame rate on the exact
 * fractional grid, BT.709 tags. `-allow_sw 0` fails instead of silently using Apple's
 * slow software encoder.
 */
export function videoToolboxH264(rate: FrameRate): string[] {
  return [
    ...['-c:v', 'h264_videotoolbox', '-allow_sw', '0'],
    ...['-profile:v', 'high', '-level', '4.2'],
    ...BITRATE_ARGS,
    ...gridAndColourArgs(rate),
  ];
}

/**
 * Windows Media Foundation H.264 (hardware when the GPU has an MFT, else Microsoft's own
 * software encoder; both ship with Windows). Unconstrained VBR at the same 10 Mb/s target.
 */
export function mediaFoundationH264(rate: FrameRate): string[] {
  return [
    ...['-c:v', 'h264_mf', '-rate_control', 'u_vbr'],
    ...BITRATE_ARGS,
    ...gridAndColourArgs(rate),
  ];
}

/** Cisco OpenH264 (BSD-2): the fallback where no OS encoder works. Bitrate mode, no skipped frames. */
export function openH264(rate: FrameRate): string[] {
  return [
    ...['-c:v', 'libopenh264', '-rc_mode', 'bitrate', '-allow_skip_frames', '0'],
    ...BITRATE_ARGS,
    ...gridAndColourArgs(rate),
  ];
}

/** Arguments for any allowed video encoder; NVENC and QSV get the shared bitrate settings. */
export function videoEncoderArgs(encoder: EncoderId, rate: FrameRate): string[] {
  if (encoder === 'h264_videotoolbox') return videoToolboxH264(rate);
  if (encoder === 'h264_mf') return mediaFoundationH264(rate);
  if (encoder === 'libopenh264') return openH264(rate);
  return ['-c:v', encoder, ...BITRATE_ARGS, ...gridAndColourArgs(rate)];
}

/** AAC at 192k, 48 kHz stereo: Apple AudioToolbox (better quality) or FFmpeg's own. */
export function aacArgs(encoder: AudioEncoderId = 'aac_at'): string[] {
  return ['-c:a', encoder, '-b:a', '192k', '-ar', String(SAMPLE_RATE), '-ac', '2'];
}

/** MP4 with the index (moov) at the front, so phones and browsers start playing at once. */
export function mp4Args(): string[] {
  return ['-movflags', '+faststart', '-f', 'mp4'];
}

export function outputArgs(rate: FrameRate, encoders: OutputEncoders): string[] {
  return [...videoEncoderArgs(encoders.video, rate), ...aacArgs(encoders.audio), ...mp4Args()];
}
