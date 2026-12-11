import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import type { ColourCorrection } from './auto-colour.js';
import type { ColourWarning, HdrStrategy } from './colour-steps.js';
import { coverFitFilters } from './cover-fit.js';
import { shiftCropPath, type CropPath } from './crop-path.js';
import { outputArgs, type OutputEncoders } from './encoder-args.js';
import { fillMaskFilters } from './fill-chain.js';
import type { Fill } from './fill-frame.js';
import { filter, FilterGraphBuilder, type Filter } from './filter-graph.js';
import type { FrameSpanPlan } from './frame-spans.js';
import {
  deliverExpr,
  inputSeek,
  windowGridFilters,
  type FrameWindow,
  type InputGrid,
} from './frame-window.js';
import type { LutGrade } from './grade-chain.js';
import { shiftLutRanges } from './grade-ranges.js';
import { loudnormPass2, type LoudnormMeasurement } from './loudnorm.js';
import type { VideoFacts } from './probe-facts.js';
import { reelAudioGraph, reelInputArgs, type ReelAudioSpec } from './reel-audio.js';
import { buildVideoChain, frameGridFilters, type VideoChainSpec } from './video-chain.js';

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
  /** Draft: decode only this window and deliver only its chosen frames (frame-window.ts). */
  readonly window?: SourceWindow;
}

interface SourceWindow {
  readonly frame: FrameWindow;
  /** Grid pts of the clip's first video frame. */
  readonly offset: number;
  /** Grid pts of the mask's first frame. */
  readonly maskOffset: number;
  /** Grid frames the clip's video holds (videoFramesOnGrid); clamps its seek (inputSeek). */
  readonly videoFrames?: number;
  /** Grid frames the mask file holds; clamps its seek. */
  readonly maskFrames?: number;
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
  const win = spec.window;
  return [
    filter('format', ['gray']),
    ...(pad ? [filter('tpad', { stop_mode: 'add', stop: mask.padFrames, color: 'white' })] : []),
    ...(win === undefined
      ? frameGridFilters(spec.plan, spec.rate)
      : windowGridFilters(win.frame, { rate: spec.rate, offset: win.maskOffset })),
    filter('scale', { w: display.width, h: display.height }),
    ...(spec.fill === undefined
      ? coverFitFilters(display, spec.size, spec.reframe)
      : fillMaskFilters(spec.fill, spec.size)),
    filter('format', ['gray']),
  ];
}

/** The window's grid for the video, with the same tail hold as the full render. */
function windowedGrid(spec: SourceFramesSpec, win: SourceWindow): Filter[] {
  return windowGridFilters(win.frame, {
    rate: spec.rate,
    offset: win.offset,
    ...(spec.holdFrames === undefined ? {} : { holdFrames: spec.holdFrames }),
  });
}

function videoSpecOf(spec: SourceFramesSpec): VideoChainSpec {
  return {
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
    ...(spec.window === undefined ? {} : { grid: windowedGrid(spec, spec.window) }),
  };
}

/**
 * The spec seen from the window's first frame: the renumbered frames start at 0 there, so
 * every per-frame expression (crop paths, grade ranges) moves back by firstFrame.
 */
function windowedSpec(spec: SourceFramesSpec, win: SourceWindow): SourceFramesSpec {
  const by = win.frame.firstFrame;
  const { reframe, fill, grade } = spec;
  return {
    ...spec,
    ...(reframe === undefined ? {} : { reframe: shiftCropPath(reframe, by) }),
    ...(fill === undefined ? {} : { fill: { ...fill, path: shiftCropPath(fill.path, by) } }),
    ...(grade?.ranges === undefined
      ? {}
      : { grade: { ...grade, ranges: shiftLutRanges(grade.ranges, by) } }),
  };
}

/** `-ss … -copyts -start_at_zero` for one input of a window; nothing without one. */
function seekArgs(spec: SourceFramesSpec, input: (win: SourceWindow) => InputGrid): string[] {
  const win = spec.window;
  if (win === undefined) return [];
  const seek = inputSeek(win.frame, spec.rate, input(win));
  return ['-ss', seek.toFixed(6), '-copyts', '-start_at_zero'];
}

const grid = (offset: number, frames: number | undefined): InputGrid =>
  frames === undefined ? { offset } : { offset, frames };

/**
 * `-i` for the clip and the mask; a window seeks each by its own first-frame offset, just
 * before its first kept frame (and never past the input's last frame).
 */
function windowedArgs(spec: SourceFramesSpec): string[] {
  const video = seekArgs(spec, (win) => grid(win.offset, win.videoFrames));
  const mask = seekArgs(spec, (win) => grid(win.maskOffset, win.maskFrames));
  return [
    ...[...video, '-i', spec.sourcePath],
    ...(spec.mask === undefined ? [] : [...mask, '-i', spec.mask.path]),
  ];
}

/**
 * Keeps only the window's chosen frames out of the decoded run, renumbered back to back. The
 * rawvideo pipe runs at a constant frame rate: a gap in the timestamps would make ffmpeg
 * repeat the frame before it to fill the gap.
 */
function deliverChain(graph: FilterGraphBuilder, input: string, spec: SourceFramesSpec): string {
  const out = graph.label('delivered');
  const { num, den } = spec.rate;
  const deliver = spec.window?.frame.deliver ?? [];
  graph.chain({
    inputs: [input],
    filters: [
      filter('select', [deliverExpr(deliver)]),
      filter('setpts', [`N*${String(den)}/${String(num)}/TB`]),
    ],
    outputs: [out],
  });
  return out;
}

/**
 * Decode → kept frames → canvas-size RGBA on stdout. The mask runs through the SAME grid,
 * select and cover fit as the video, then `alphamerge` copies it into alpha. Without a
 * mask, alpha is 255 everywhere (format=rgba from YUV).
 *
 * The mask file (0003) is upright, uncropped, at the display aspect and at most 960 px, so
 * scaling it to the display size makes it pixel-for-pixel the auto-rotated picture; it is
 * scaled after `select` (same result, fewer frames to scale). Pinned by mask-alignment test.
 *
 * With a `window`, each input seeks to just before it and only its chosen frames come out,
 * each byte-equal to the same frame of the full command (frame-window.ts).
 */
export function sourceFramesCommand(full: SourceFramesSpec): SourceFramesCommand {
  const spec = full.window === undefined ? full : windowedSpec(full, full.window);
  const graph = new FilterGraphBuilder();
  const chain = buildVideoChain(graph, videoSpecOf(spec));
  let out = chain.label;
  if (spec.mask !== undefined) {
    const mask = graph.label('mask');
    graph.chain({ inputs: ['1:v:0'], filters: maskFilters(spec, spec.mask), outputs: [mask] });
    out = graph.label('frames');
    graph.chain({ inputs: [chain.label, mask], filters: [filter('alphamerge')], outputs: [out] });
  }
  if (spec.window !== undefined) out = deliverChain(graph, out, spec);
  const args = [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'error', ...windowedArgs(spec)],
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
