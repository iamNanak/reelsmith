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
 * What every encoder shares: a keyframe every 2 s (drafts: every `gopSeconds`), constant
 * frame rate on the exact fractional grid, 4:2:0 and BT.709 limited-range tags.
 */
function gridAndColourArgs(rate: FrameRate, gopSeconds = GOP_SECONDS): string[] {
  const gop = Math.round((gopSeconds * rate.num) / rate.den);
  return [
    ...['-g', String(gop), '-r', `${String(rate.num)}/${String(rate.den)}`, '-fps_mode', 'cfr'],
    ...['-pix_fmt', 'yuv420p', '-color_range', 'tv'],
    ...['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
  ];
}

/** 10 Mb/s average, 14 Mb/s peak (the free-space check assumes this peak). */
const REEL_BITRATE_ARGS = ['-b:v', '10M', '-maxrate', '14M', '-bufsize', '28M'];

/**
 * The reel's 10 Mb/s settings, or (for the share copy) a capped average of `kbps` with a
 * two-second buffer, so the file size stays close to bitrate × length.
 */
function bitrateArgs(kbps?: number): string[] {
  if (kbps === undefined) return REEL_BITRATE_ARGS;
  const rate = `${String(kbps)}k`;
  return ['-b:v', rate, '-maxrate', rate, '-bufsize', `${String(2 * kbps)}k`];
}

/**
 * Apple VideoToolbox H.264: High profile, level 4.2 (enough for 1080×1920 at 60 fps),
 * 10 Mb/s VBR capped at 14 Mb/s, a keyframe every 2 s, constant frame rate on the exact
 * fractional grid, BT.709 tags. `-allow_sw 0` fails instead of silently using Apple's
 * slow software encoder.
 */
export function videoToolboxH264(rate: FrameRate, kbps?: number): string[] {
  return [
    ...['-c:v', 'h264_videotoolbox', '-allow_sw', '0'],
    ...['-profile:v', 'high', '-level', '4.2'],
    ...bitrateArgs(kbps),
    ...gridAndColourArgs(rate),
  ];
}

/**
 * Windows Media Foundation H.264 (hardware when the GPU has an MFT, else Microsoft's own
 * software encoder; both ship with Windows). Unconstrained VBR at the same 10 Mb/s target.
 */
export function mediaFoundationH264(rate: FrameRate, kbps?: number): string[] {
  return [
    ...['-c:v', 'h264_mf', '-rate_control', 'u_vbr'],
    ...bitrateArgs(kbps),
    ...gridAndColourArgs(rate),
  ];
}

/** Cisco OpenH264 (BSD-2): the fallback where no OS encoder works. Bitrate mode, no skipped frames. */
export function openH264(rate: FrameRate, kbps?: number): string[] {
  return [
    ...['-c:v', 'libopenh264', '-rc_mode', 'bitrate', '-allow_skip_frames', '0'],
    ...bitrateArgs(kbps),
    ...gridAndColourArgs(rate),
  ];
}

/**
 * Arguments for any allowed video encoder; NVENC and QSV get the shared bitrate settings.
 * `kbps` replaces the reel's 10 Mb/s with a capped average (the share copy).
 */
export function videoEncoderArgs(encoder: EncoderId, rate: FrameRate, kbps?: number): string[] {
  if (encoder === 'h264_videotoolbox') return videoToolboxH264(rate, kbps);
  if (encoder === 'h264_mf') return mediaFoundationH264(rate, kbps);
  if (encoder === 'libopenh264') return openH264(rate, kbps);
  return ['-c:v', encoder, ...bitrateArgs(kbps), ...gridAndColourArgs(rate)];
}

/** Drafts: 4 Mb/s average with no peak cap, a keyframe each second (one MSE append point). */
const DRAFT_BITRATE_ARGS = ['-b:v', '4M'];
const DRAFT_GOP_SECONDS = 1;

function draftRateControl(encoder: EncoderId): string[] {
  if (encoder === 'h264_videotoolbox') {
    return [
      ...['-c:v', encoder, '-allow_sw', '0', '-realtime', '1', '-profile:v', 'high', '-bf', '0'],
      ...DRAFT_BITRATE_ARGS,
    ];
  }
  if (encoder === 'h264_mf') {
    return ['-c:v', encoder, '-rate_control', 'u_vbr', '-bf', '0', ...DRAFT_BITRATE_ARGS];
  }
  if (encoder === 'libopenh264') {
    return [
      ...['-c:v', encoder, '-rc_mode', 'bitrate', '-allow_skip_frames', '0'],
      ...DRAFT_BITRATE_ARGS,
    ];
  }
  return ['-c:v', encoder, '-bf', '0', ...DRAFT_BITRATE_ARGS];
}

/**
 * A fast low-res draft window: the reel's encoder without B-frames (VideoToolbox in real-time
 * mode), 4 Mb/s, a keyframe every second, the same grid and colour tags as the reel.
 */
export function draftVideoArgs(encoder: EncoderId, rate: FrameRate): string[] {
  return [...draftRateControl(encoder), ...gridAndColourArgs(rate, DRAFT_GOP_SECONDS)];
}

/**
 * The draft's MediaSource type: OpenH264 writes Constrained Baseline 3.1, every other
 * encoder High (named at level 4.0; a lower real level still plays).
 */
export function draftMime(encoder: EncoderId): string {
  const codec = encoder === 'libopenh264' ? 'avc1.42E01F' : 'avc1.640028';
  return `video/mp4; codecs="${codec}"`;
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
