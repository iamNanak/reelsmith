import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import type { ColourWarning, HdrStrategy } from './colour-steps.js';
import type { CropPath } from './crop-path.js';
import { outputArgs, type OutputEncoders } from './encoder-args.js';
import type { Fill } from './fill-frame.js';
import { filter, FilterGraphBuilder } from './filter-graph.js';
import type { LutGrade } from './grade-chain.js';
import { loudnormPass2, type LoudnormMeasurement } from './loudnorm.js';
import type { ProbeFacts } from './probe-facts.js';
import { reelAudioGraph, reelInputArgs, type ReelAudioSpec } from './reel-audio.js';
import { buildVideoChain } from './video-chain.js';

export interface SourceReelCommandSpec {
  readonly audio: ReelAudioSpec;
  readonly source: ProbeFacts;
  readonly rate: FrameRate;
  /** Output canvas size, from schema's `canvasSize`. */
  readonly size: CanvasSize;
  readonly loudness: LoudnormMeasurement;
  readonly partPath: string;
  /** The machine's encoders, from checkToolchain. */
  readonly encoders: OutputEncoders;
  readonly hdr?: HdrStrategy;
  readonly grade?: LutGrade;
  /** Grid frames to hold the last picture for when the audio outlasts the video (holdFrames). */
  readonly holdFrames?: number;
  /** Auto-reframe path: the crop follows it instead of the centre (reframePath). */
  readonly reframe?: CropPath;
  /** Barred source: blur-fill instead of the cover fit. */
  readonly fill?: Fill;
}

export interface SourceReelCommand {
  readonly args: readonly string[];
  readonly warnings: readonly ColourWarning[];
}

/**
 * The full ffmpeg command for source mode (no render pass): cut + colour + cover-fit (to the
 * canvas; the crop follows `reframe` when given) + grade the source video, mix (speech, music, SFX) and loudness-normalise the audio
 * (pass 2), encode H.264 + AAC to the `.part` path. Progress goes to stderr as `frame=N`
 * lines (`-progress pipe:2`).
 */
export function buildSourceReelCommand(spec: SourceReelCommandSpec): SourceReelCommand {
  const { video } = spec.source;
  if (video === undefined) throw new Error('source has no video stream');
  const graph = new FilterGraphBuilder();
  const chain = buildVideoChain(graph, {
    input: '0:v:0',
    plan: spec.audio.plan,
    rate: spec.rate,
    video,
    size: spec.size,
    pixelFormat: 'yuv420p',
    ...(spec.hdr === undefined ? {} : { hdr: spec.hdr }),
    ...(spec.grade === undefined ? {} : { grade: spec.grade }),
    ...(spec.holdFrames === undefined ? {} : { holdFrames: spec.holdFrames }),
    ...(spec.reframe === undefined ? {} : { reframe: spec.reframe }),
    ...(spec.fill === undefined ? {} : { fill: spec.fill }),
  });
  const mix = reelAudioGraph(graph, spec.audio);
  const normalise = loudnormPass2(spec.loudness);
  graph.chain({
    inputs: [mix],
    filters: normalise.length > 0 ? normalise : [filter('anull')],
    outputs: ['reel_audio'],
  });
  const args = [
    ...['-hide_banner', '-nostdin', '-nostats', '-progress', 'pipe:2', '-y'],
    ...reelInputArgs(spec.audio),
    ...['-filter_complex', graph.build()],
    ...['-map', `[${chain.label}]`, '-map', '[reel_audio]'],
    ...outputArgs(spec.rate, spec.encoders),
    spec.partPath,
  ];
  return { args, warnings: chain.warnings };
}

/** Percent done from a `-progress` line (`frame=123`), or undefined for other lines. */
export function progressPercent(line: string, frameCount: number): number | undefined {
  const frame = /^frame=(\d+)$/.exec(line.trim())?.[1];
  if (frame === undefined || frameCount <= 0) return undefined;
  return Math.min(100, (Number(frame) / frameCount) * 100);
}
