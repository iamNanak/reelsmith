import type { FrameRate } from '@reelsmith/schema';
import { mp4Args, videoEncoderArgs, type OutputEncoders } from './encoder-args.js';

/**
 * A reel above this many bytes also gets a share copy. Decimal megabytes, as chat apps and
 * mail clients count them.
 */
export const SHARE_LIMIT_BYTES = 28_000_000;
/** What the share copy aims for: half a megabyte under the limit. */
const SHARE_TARGET_BYTES = 27_500_000;
/** The reel's AAC audio (copied, not re-encoded) and the MP4 container's own overhead. */
const AUDIO_KBPS = 192;
const CONTAINER_KBPS = 8;
/** Under this the picture falls apart; such reels (about 7 minutes or more) get no copy. */
export const MIN_SHARE_KBPS = 300;
/** A retry aims this much lower than the first try's overshoot alone suggests. */
const RETRY_MARGIN = 0.95;

/** The video bitrate that fits the reel into the target size with its audio, in kbit/s. */
export function shareVideoKbps(durationMs: number): number {
  if (durationMs <= 0) return 0;
  const totalKbps = Math.floor((SHARE_TARGET_BYTES * 8) / durationMs);
  return Math.max(0, totalKbps - AUDIO_KBPS - CONTAINER_KBPS);
}

/**
 * The bitrate for a second try after the first came out at `sizeBytes`. Hardware encoders
 * (VideoToolbox, Media Foundation) and OpenH264 have no two-pass mode and can overshoot.
 */
export function retryKbps(kbps: number, sizeBytes: number): number {
  return Math.floor(kbps * (SHARE_TARGET_BYTES / sizeBytes) * RETRY_MARGIN);
}

export interface ShareCopyCommand {
  /** The finished, verified reel. */
  readonly inPath: string;
  readonly partPath: string;
  readonly encoders: OutputEncoders;
  readonly rate: FrameRate;
  readonly videoKbps: number;
}

/**
 * ffmpeg arguments for the share copy: the reel's video re-encoded at `videoKbps` with the
 * same encoder, frame grid and BT.709 tags; the audio copied untouched, so loudness and
 * true peak stay exactly as mixed.
 */
export function shareCopyArgs(cmd: ShareCopyCommand): string[] {
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-progress', 'pipe:2', '-y'],
    ...['-i', cmd.inPath, '-map', '0:v:0', '-map', '0:a:0?'],
    ...videoEncoderArgs(cmd.encoders.video, cmd.rate, cmd.videoKbps),
    ...['-c:a', 'copy'],
    ...mp4Args(),
    cmd.partPath,
  ];
}
