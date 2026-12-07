import {
  engineError,
  err,
  ok,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import { outputArgs, type OutputEncoders } from './encoder-args.js';
import { filter, FilterGraphBuilder, type Filter } from './filter-graph.js';
import { frameToSample, SAMPLE_RATE } from './rational.js';
import { buildSilence } from './speech-chain.js';

/**
 * Story mode backdrop: a clip with no footage, made only from colour. A three-colour linear
 * gradient turns slowly about the centre (a fixed angle per second, never random), under a
 * soft fixed vignette that keeps captions readable at the edges. The audio is exact-length
 * silence, or the user's voiceover after a short lead-in, padded with silence to the end.
 */

/** How fast the gradient turns: about 2.6° a second, so a 60 s story turns about 155°. */
const BACKDROP_TURN_RAD_PER_SECOND = 0.045;
/** Vignette angle (ffmpeg default π/5 is darker); 0.5 rad only shades the corners. */
const VIGNETTE_ANGLE = 0.5;
const HEX_COLOUR = /^#([0-9a-fA-F]{6})$/;

export interface BackdropVoiceover {
  readonly path: string;
  /** Silence before the voice starts. */
  readonly delayMs: number;
}

export interface BackdropCommandSpec {
  readonly size: CanvasSize;
  readonly rate: FrameRate;
  readonly frameCount: number;
  /** Two to eight ffmpeg colours (`0xRRGGBB`, from ffmpegColours), dark first. */
  readonly colors: readonly string[];
  readonly voiceover?: BackdropVoiceover;
  readonly partPath: string;
  /** This machine's encoders, from checkToolchain. */
  readonly encoders: OutputEncoders;
}

/** `#0b1026` → `0x0B1026`, ffmpeg's colour syntax; anything else is BACKDROP_INVALID. */
export function ffmpegColours(colors: readonly string[]): Result<string[], EngineError> {
  const bad = colors.find((colour) => !HEX_COLOUR.test(colour));
  if (bad !== undefined || colors.length < 2 || colors.length > 8) {
    return err(
      engineError(
        'BACKDROP_INVALID',
        `Backdrop colours must be 2 to 8 "#rrggbb" values; got ${JSON.stringify(colors)}.`,
      ),
    );
  }
  return ok(colors.map((colour) => `0x${colour.slice(1).toUpperCase()}`));
}

/** Frames that cover `durationMs` on the rate's grid (rounded up, at least one). */
export function backdropFrameCount(durationMs: number, rate: FrameRate): number {
  return Math.max(1, Math.ceil((durationMs * rate.num) / (rate.den * 1000) - 1e-9));
}

/** The turn per frame for this rate, so the motion per second is the same at any frame rate. */
function turnPerFrame(rate: FrameRate): number {
  return (BACKDROP_TURN_RAD_PER_SECOND * rate.den) / rate.num;
}

export function backdropVideoFilters(spec: {
  readonly size: CanvasSize;
  readonly rate: FrameRate;
  readonly colors: readonly string[];
}): Filter[] {
  const { width, height } = spec.size;
  const stops = Object.fromEntries(spec.colors.map((colour, k) => [`c${String(k)}`, colour]));
  return [
    filter('gradients', {
      s: `${String(width)}x${String(height)}`,
      r: `${String(spec.rate.num)}/${String(spec.rate.den)}`,
      n: spec.colors.length,
      ...stops,
      x0: 0,
      y0: 0,
      x1: width,
      y1: height,
      speed: turnPerFrame(spec.rate),
      seed: 1,
    }),
    filter('vignette', { angle: VIGNETTE_ANGLE }),
    filter('scale', { out_color_matrix: 'bt709', out_range: 'tv' }),
    filter('format', ['yuv420p']),
    filter('setsar', ['1']),
  ];
}

function voiceoverChain(
  graph: FilterGraphBuilder,
  voiceover: BackdropVoiceover,
  sampleCount: number,
): string {
  const out = graph.label('voice');
  graph.chain({
    inputs: ['0:a:0'],
    filters: [
      filter('aresample', [SAMPLE_RATE]),
      filter('aformat', { sample_fmts: 'fltp', channel_layouts: 'stereo' }),
      filter('adelay', { delays: Math.round(voiceover.delayMs), all: 1 }),
      filter('apad', { whole_len: sampleCount }),
      filter('atrim', { end_sample: sampleCount }),
      filter('asetpts', ['N/SR/TB']),
    ],
    outputs: [out],
  });
  return out;
}

/**
 * The ffmpeg argv that writes the backdrop to `partPath`: exactly `frameCount` frames and
 * the matching number of 48 kHz samples, H.264 + AAC through the same encoder settings as
 * a reel. Progress goes to stderr as `frame=N` lines.
 */
export function buildBackdropCommand(spec: BackdropCommandSpec): string[] {
  const graph = new FilterGraphBuilder();
  graph.chain({ filters: backdropVideoFilters(spec), outputs: ['backdrop_video'] });
  const sampleCount = frameToSample(spec.frameCount, spec.rate, SAMPLE_RATE);
  const audio =
    spec.voiceover === undefined
      ? buildSilence(graph, { sampleCount, sampleRate: SAMPLE_RATE })
      : voiceoverChain(graph, spec.voiceover, sampleCount);
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-progress', 'pipe:2', '-y'],
    ...(spec.voiceover === undefined ? [] : ['-i', spec.voiceover.path]),
    ...['-filter_complex', graph.build()],
    ...['-map', '[backdrop_video]', '-map', `[${audio}]`],
    ...['-frames:v', String(spec.frameCount)],
    ...outputArgs(spec.rate, spec.encoders),
    spec.partPath,
  ];
}
