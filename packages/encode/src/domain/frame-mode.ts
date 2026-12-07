import type { FrameRate } from '@reelsmith/schema';
import type { ColourWarning, HdrStrategy } from './colour-steps.js';
import { coverFitFilters, REEL_SIZE } from './cover-fit.js';
import { outputArgs } from './encoder-args.js';
import { filter, FilterGraphBuilder, type Filter } from './filter-graph.js';
import type { FrameSpanPlan } from './frame-spans.js';
import { loudnormPass2, type LoudnormMeasurement } from './loudnorm.js';
import type { VideoFacts } from './probe-facts.js';
import { reelAudioGraph, reelInputArgs, type ReelAudioSpec } from './reel-audio.js';
import { buildVideoChain, frameGridFilters } from './video-chain.js';

/** Bytes in one 1080×1920 RGBA frame (8,294,400). */
export const RGBA_FRAME_BYTES = REEL_SIZE.width * REEL_SIZE.height * 4;

const rateText = (rate: FrameRate): string => `${String(rate.num)}/${String(rate.den)}`;

export interface SourceFramesSpec {
  readonly sourcePath: string;
  readonly video: VideoFacts;
  readonly plan: FrameSpanPlan;
  readonly rate: FrameRate;
  /** Person mask (gray8, same frame grid as the clip). Its luma becomes the alpha channel. */
  readonly mask?: MaskInput;
  readonly hdr?: HdrStrategy;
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
    ...coverFitFilters(display, REEL_SIZE),
    filter('format', ['gray']),
  ];
}

/**
 * Decode → kept frames → 1080×1920 RGBA on stdout. The mask runs through the SAME grid,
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
    pixelFormat: 'rgba',
    ...(spec.hdr === undefined ? {} : { hdr: spec.hdr }),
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
  readonly loudness: LoudnormMeasurement;
  readonly partPath: string;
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
  const size = `${String(REEL_SIZE.width)}x${String(REEL_SIZE.height)}`;
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'error', '-y'],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', size, '-framerate', rateText(spec.rate)],
    ...['-i', 'pipe:0', ...reelInputArgs(spec.audio)],
    ...['-filter_complex', graph.build(), '-map', '[reel_video]', '-map', '[reel_audio]'],
    ...outputArgs(spec.rate),
    spec.partPath,
  ];
}
