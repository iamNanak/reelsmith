import { STILL_SCALE_FLAGS, type StillColour } from '@reelsmith/platform';
import type { FrameRate } from '@reelsmith/schema';
import type { Size } from './cover-fit.js';
import { filter, FilterGraphBuilder, type Filter } from './filter-graph.js';

const QUIET = ['-hide_banner', '-nostdin', '-nostats', '-v', 'error'];
const seconds = (ms: number): string => (Math.max(0, ms) / 1000).toFixed(3);

export interface ClipFramesSpec {
  readonly path: string;
  /** Clip time of the first frame out. */
  readonly startMs: number;
  /** Every frame is cropped to fill exactly this size (CSS `object-fit: cover`). */
  readonly size: Size;
  /** The reel's frame rate: one frame out per output frame. */
  readonly rate: FrameRate;
  /** How to read the stream's colours: platform's `stillColour` of its probe tags. */
  readonly colour: StillColour;
}

/** HDR steps, the reel's frame grid, then a cover fit to the box with the stream's own matrix. */
export function clipFrameFilters(spec: ClipFramesSpec): Filter[] {
  const { width: w, height: h } = spec.size;
  return [
    ...spec.colour.steps.map((step) => filter(step.name, step.args)),
    filter('fps', { fps: `${String(spec.rate.num)}/${String(spec.rate.den)}` }),
    filter('scale', {
      w,
      h,
      force_original_aspect_ratio: 'increase',
      flags: STILL_SCALE_FLAGS,
      ...spec.colour.scale,
    }),
    filter('crop', { w, h }),
    filter('format', ['rgba']),
  ];
}

/**
 * Raw RGBA frames of a B-roll clip on stdout, video only (audio, subtitles and data are never
 * read). `-ss` before `-i` seeks to the keyframe before and decodes forward, so frame k shows
 * clip time `startMs + k / rate`.
 */
export function clipFramesArgs(spec: ClipFramesSpec): string[] {
  const graph = new FilterGraphBuilder().chain({ filters: clipFrameFilters(spec) });
  return [
    ...[...QUIET, '-ss', seconds(spec.startMs), '-i', spec.path],
    ...['-map', '0:v:0', '-an', '-sn', '-dn', '-vf', graph.build()],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
  ];
}

/**
 * The frame number (from a reader started at `startMs`) that shows clip time `frameMs`;
 * negative when that time is before the reader's start.
 */
export function clipFrameIndex(startMs: number, frameMs: number, rate: FrameRate): number {
  return Math.round(((frameMs - startMs) * rate.num) / (rate.den * 1000));
}

/** Tiny grey frames for measuring motion: `size` pixels each, `fps` a second, the first `maxMs`. */
export function motionSampleArgs(spec: {
  readonly path: string;
  readonly fps: number;
  readonly size: Size;
  readonly maxMs: number;
}): string[] {
  const { width: w, height: h } = spec.size;
  const graph = new FilterGraphBuilder().chain({
    filters: [
      filter('fps', { fps: spec.fps }),
      filter('scale', { w, h }),
      filter('format', ['gray']),
    ],
  });
  return [
    ...[...QUIET, '-t', seconds(spec.maxMs), '-i', spec.path],
    ...['-map', '0:v:0', '-an', '-sn', '-dn', '-vf', graph.build()],
    ...['-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
  ];
}

/** Mean absolute change between each grey frame and the one before (0–255); first is 0. */
export function frameChanges(bytes: Uint8Array, frameBytes: number): number[] {
  const count = Math.floor(bytes.length / frameBytes);
  const changes: number[] = [];
  for (let f = 0; f < count; f += 1) {
    if (f === 0) {
      changes.push(0);
      continue;
    }
    let sum = 0;
    const at = f * frameBytes;
    for (let i = 0; i < frameBytes; i += 1) {
      sum += Math.abs((bytes[at + i] ?? 0) - (bytes[at - frameBytes + i] ?? 0));
    }
    changes.push(sum / frameBytes);
  }
  return changes;
}

/**
 * Where to start a `spanMs` window of the clip so it holds the most motion (`changes` sampled
 * `fps` times a second). Ties keep the earliest; a clip no longer than the span starts at 0.
 */
export function bestMotionStartMs(
  changes: readonly number[],
  window: { readonly fps: number; readonly spanMs: number },
): number {
  const span = Math.max(1, Math.round((window.spanMs * window.fps) / 1000));
  if (changes.length <= span) return 0;
  let sum = changes.slice(1, span + 1).reduce((a, b) => a + b, 0);
  let best = { start: 0, sum };
  for (let start = 1; start + span < changes.length; start += 1) {
    sum += (changes[start + span] ?? 0) - (changes[start] ?? 0);
    if (sum > best.sum) best = { start, sum };
  }
  return Math.round((best.start * 1000) / window.fps);
}
