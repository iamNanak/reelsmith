import type { FrameRate } from '@reelsmith/schema';
import { aacArgs, mp4Args, videoEncoderArgs, type OutputEncoders } from './encoder-args.js';

/** A stream copy may start this much before the span (the plan cuts the extra head off). */
export const MAX_COPY_LEAD_MS = 3_000;

/** copy: from the keyframe at or before the span, no quality loss; encode: frame-exact. */
export type CutMode = 'copy' | 'encode';

export interface CutChoice {
  readonly mode: CutMode;
  /** Source time the cut file's 0 is. */
  readonly fromMs: number;
}

/** Copy from the last keyframe at or before the span when it is close enough, else re-encode. */
export function chooseCut(keyframesMs: readonly number[], startMs: number): CutChoice {
  const before = keyframesMs.filter((k) => k <= startMs);
  const keyframe = before.length === 0 ? undefined : Math.max(...before);
  return keyframe !== undefined && startMs - keyframe <= MAX_COPY_LEAD_MS
    ? { mode: 'copy', fromMs: keyframe }
    : { mode: 'encode', fromMs: startMs };
}

const seconds = (ms: number): string => (ms / 1000).toFixed(4);

/** Video packets (no decoding) from a little before the copy lead up to the span start. */
export function keyframeProbeArgs(input: string, startMs: number): string[] {
  const from = Math.max(0, startMs - MAX_COPY_LEAD_MS - 1_000);
  return [
    ...['-v', 'error', '-select_streams', 'v:0'],
    ...['-read_intervals', `${seconds(from)}%${seconds(startMs + 100)}`],
    ...['-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0', input],
  ];
}

/** Keyframe times from `pts_time,flags` lines ("12.345000,K__"). */
export function parseKeyframes(text: string): number[] {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim().split(','))
    .filter(([pts, flags]) => flags?.includes('K') === true && pts !== undefined && pts !== '')
    .map(([pts]) => Math.round(Number(pts) * 1000))
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => a - b);
}

export interface CutSpanCommand {
  readonly inPath: string;
  readonly partPath: string;
  readonly choice: CutChoice;
  readonly endMs: number;
  readonly encoders: OutputEncoders;
  readonly rate: FrameRate;
}

/**
 * The span as its own MP4. Input seeking either way; a copy seeks half a millisecond past its
 * keyframe so rounding never lands on the keyframe before, and the muxer moves the keyframe to
 * 0. A re-encode uses the machine's encoder (never x264) on the source's frame grid.
 */
export function cutSpanArgs(cmd: CutSpanCommand): string[] {
  const { choice } = cmd;
  const seek = choice.mode === 'copy' ? choice.fromMs + 0.5 : choice.fromMs;
  const codecs =
    choice.mode === 'copy'
      ? ['-c', 'copy', '-avoid_negative_ts', 'make_zero']
      : [...videoEncoderArgs(cmd.encoders.video, cmd.rate), ...aacArgs(cmd.encoders.audio)];
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-progress', 'pipe:2', '-y'],
    ...['-ss', seconds(seek), '-t', seconds(cmd.endMs - seek), '-i', cmd.inPath],
    ...['-map', '0:v:0', '-map', '0:a:0?', ...codecs],
    ...mp4Args(),
    cmd.partPath,
  ];
}
