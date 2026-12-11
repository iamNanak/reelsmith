import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import type { ColourCorrection } from './auto-colour.js';
import type { ColourWarning, HdrStrategy } from './colour-steps.js';
import { coverFitFilters } from './cover-fit.js';
import type { CropPath } from './crop-path.js';
import { outputArgs, type OutputEncoders } from './encoder-args.js';
import { fillMaskFilters } from './fill-chain.js';
import type { Fill } from './fill-frame.js';
import { filter, FilterGraphBuilder, type Filter } from './filter-graph.js';
import type { FrameSpanPlan } from './frame-spans.js';
import type { LutGrade } from './grade-chain.js';
import { loudnormPass2, type LoudnormMeasurement } from './loudnorm.js';
import type { VideoFacts } from './probe-facts.js';
import { reelAudioGraph, reelInputArgs, type ReelAudioSpec } from './reel-audio.js';
import { buildVideoChain, frameGridFilters } from './video-chain.js';

const rateText = (rate: FrameRate): string => `${String(rate.num)}/${String(rate.den)}`;

export interface SourceFramesSpec {
  readonly sourcePath: string;
  readonly video: VideoFacts;
  readonly plan: FrameSpanPlan;
  readonly rate: FrameRate;
  /** Output canvas size, from schema's `canvasSize`. */
  readonly size: CanvasSize;
  /** Person mask (gray8, same frame grid as the clip). Its luma becomes the alpha channel. */
  readonly mask?: MaskInput;
  readonly hdr?: HdrStrategy;
  /** Colour look on the footage (before alphamerge; the mask is never graded). */
  readonly grade?: LutGrade;
  /** Auto colour correction (auto-colour.ts), before the grade. */
  readonly correction?: ColourCorrection;
  /** Grid frames to hold the last picture for when the audio outlasts the video (holdFrames). */
  readonly holdFrames?: number;
  /** Auto-reframe path: the video AND the mask crop follow it, frame for frame. */
  readonly reframe?: CropPath;
  /** Barred source: blur-fill; the mask takes the picture's cut and fit, 0 on the backdrop. */
  readonly fill?: Fill;
}

export interface MaskInput {
  readonly path: string;
  /** Opaque frames appended when the mask is short (see maskFit). */
  readonly padFrames: number;
}

export interface SourceFramesCommand {
  readonly args: string[];
  readonly warnings: readonly ColourWarning[];
}

/** gray first, so the white pad is exactly 255 whatever the file's pixel format. */
function maskFilters(spec: SourceFramesSpec, mask: MaskInput): Filter[] {
  const display = { width: spec.video.displayWidth, height: spec.video.displayHeight };
  const pad = mask.padFrames > 0;
  return [
    filter('format', ['gray']),
    ...(pad ? [filter('tpad', { stop_mode: 'add', stop: mask.padFrames, color: 'white' })] : []),
    ...frameGridFilters(spec.plan, spec.rate),
    filter('scale', { w: display.width, h: display.height }),
    ...(spec.fill === undefined
      ? coverFitFilters(display, spec.size, spec.reframe)
      : fillMaskFilters(spec.fill, spec.size)),
    filter('format', ['gray']),
  ];
}

/**
 * Decode → kept frames → canvas-size RGBA on stdout. The mask runs through the SAME grid,
 * select and cover fit as the video, then `alphamerge` copies it into alpha. Without a
 * mask, alpha is 255 everywhere (format=rgba from YUV).
 *
 * The mask file (0003) is upright, uncropped, at the display aspect and at most 960 px, so
 * scaling it to the display size makes it pixel-for-pixel the auto-rotated picture; it is
 * scaled after `select` (same result, fewer frames to scale). Pinned by mask-alignment test.
 */
export function sourceFramesCommand(spec: SourceFramesSpec): SourceFramesCommand {
  const graph = new FilterGraphBuilder();
  const chain = buildVideoChain(graph, {
    input: '0:v:0',
    plan: spec.plan,
    rate: spec.rate,
    video: spec.video,
    size: spec.size,
    pixelFormat: 'rgba',
    ...(spec.hdr === undefined ? {} : { hdr: spec.hdr }),
    ...(spec.grade === undefined ? {} : { grade: spec.grade }),
    ...(spec.correction === undefined ? {} : { correction: spec.correction }),
    ...(spec.holdFrames === undefined ? {} : { holdFrames: spec.holdFrames }),
    ...(spec.reframe === undefined ? {} : { reframe: spec.reframe }),
    ...(spec.fill === undefined ? {} : { fill: spec.fill }),
  });
  let out = chain.label;
  if (spec.mask !== undefined) {
    const mask = graph.label('mask');
    graph.chain({ inputs: ['1:v:0'], filters: maskFilters(spec, spec.mask), outputs: [mask] });
    out = graph.label('frames');
    graph.chain({ inputs: [chain.label, mask], filters: [filter('alphamerge')], outputs: [out] });
  }
  const args = [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'error', '-i', spec.sourcePath],
    ...(spec.mask === undefined ? [] : ['-i', spec.mask.path]),
    ...['-filter_complex', graph.build(), '-map', `[${out}]`, '-an'],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
  ];
  return { args, warnings: chain.warnings };
}

export interface ReelEncoderSpec {
  /** The clip must be input 1: input 0 is the RGBA pipe. */
  readonly audio: ReelAudioSpec & { readonly sourceInput: 1 };
  readonly rate: FrameRate;
  /** Size of the RGBA frames render writes: the canvas size. */
  readonly size: CanvasSize;
  readonly loudness: LoudnormMeasurement;
  readonly partPath: string;
  /** The machine's encoders, from checkToolchain. */
  readonly encoders: OutputEncoders;
}

/**
 * Rendered RGBA frames on stdin + the clip's audio → H.264/AAC MP4 at `partPath`.
 * RGBA → YUV uses BT.709 limited range to match the output tags.
 */
export function reelEncoderCommand(spec: ReelEncoderSpec): string[] {
  const graph = new FilterGraphBuilder();
  graph.chain({
    inputs: ['0:v:0'],
    filters: [
      filter('scale', { out_color_matrix: 'bt709', out_range: 'tv' }),
      filter('format', ['yuv420p']),
    ],
    outputs: ['reel_video'],
  });
  const mix = reelAudioGraph(graph, spec.audio);
  const normalise = loudnormPass2(spec.loudness);
  graph.chain({
    inputs: [mix],
    filters: normalise.length > 0 ? normalise : [filter('anull')],
    outputs: ['reel_audio'],
  });
  const size = `${String(spec.size.width)}x${String(spec.size.height)}`;
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'error', '-y'],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', size, '-framerate', rateText(spec.rate)],
    ...['-i', 'pipe:0', ...reelInputArgs(spec.audio)],
    ...['-filter_complex', graph.build(), '-map', '[reel_video]', '-map', '[reel_audio]'],
    ...outputArgs(spec.rate, spec.encoders),
    spec.partPath,
  ];
}
