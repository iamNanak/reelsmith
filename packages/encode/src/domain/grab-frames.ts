import { STILL_SCALE_FLAGS, type StillColour } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { Size } from './cover-fit.js';
import { filter, FilterGraphBuilder, type Filter } from './filter-graph.js';
import type { VideoFacts } from './probe-facts.js';

/** At most this many stills per call (0003; mcp's `look` asks for ≤ 8). */
const MAX_GRABS = 8;
/** Each JPEG must fit in this many bytes (mcp's per-image limit). */
export const MAX_JPEG_BYTES = 400 * 1024;
const MIN_STILL_SIZE = 16;
const MAX_STILL_SIZE = 4096;

/**
 * ffmpeg mjpeg quality steps, best first. qscale 3 is the "≈ 75" start (ffmpeg's qscale has
 * no exact IJG-quality mapping); each retry after an over-size JPEG takes the next step.
 */
export const JPEG_QSCALES: readonly number[] = [3, 5, 8, 12, 20, 31];

export interface GrabCheckInput {
  readonly atMs: readonly number[];
  readonly maxSize: number;
}

/** Validates a grab request; returns the times with duplicates removed, in request order. */
export function checkGrabRequest(req: GrabCheckInput): Result<number[], EngineError> {
  const bad = req.atMs.find((t) => !Number.isFinite(t) || t < 0);
  if (bad !== undefined) {
    return err(
      engineError('GRAB_TIME_INVALID', `Frame time ${String(bad)} ms is not a time in the clip.`),
    );
  }
  const { maxSize } = req;
  if (!Number.isInteger(maxSize) || maxSize < MIN_STILL_SIZE || maxSize > MAX_STILL_SIZE) {
    const range = `${String(MIN_STILL_SIZE)}–${String(MAX_STILL_SIZE)}`;
    return err(engineError('GRAB_SIZE_INVALID', `maxSize must be a whole number in ${range}.`));
  }
  const times = [...new Set(req.atMs)];
  if (times.length > MAX_GRABS) {
    return err(
      engineError(
        'GRAB_TOO_MANY',
        `Asked for ${String(times.length)} frames; at most ${String(MAX_GRABS)} per call.`,
        'Split the times over several calls.',
      ),
    );
  }
  return ok(times);
}

const FALLBACK_FRAME_MS = 1000 / 30;

/** Average frame length of the stream (30 fps when ffprobe does not know it). */
export function frameMsOf(video: VideoFacts): number {
  const rate = video.avgFrameRate ?? video.rFrameRate;
  return rate === undefined ? FALLBACK_FRAME_MS : (1000 * rate.den) / rate.num;
}

/** Time of the last frame: one average frame before the end, never below 0. */
export function lastFrameMs(video: VideoFacts, formatDurationMs: number): number {
  const duration = video.durationMs ?? formatDurationMs;
  return Math.max(0, Math.floor(duration - frameMsOf(video)));
}

/** Clamps times past the last frame onto it; drops duplicates that clamping created. */
export function clampTimes(times: readonly number[], lastMs: number): number[] {
  return [...new Set(times.map((t) => Math.min(t, lastMs)))];
}

/** Longest edge = maxSize (never larger than the source), display aspect kept. */
export function stillSize(display: Size, maxSize: number): Size {
  const longest = Math.max(display.width, display.height);
  const scale = Math.min(1, maxSize / longest);
  return {
    width: Math.max(1, Math.round(display.width * scale)),
    height: Math.max(1, Math.round(display.height * scale)),
  };
}

export interface JpegAttempt {
  readonly size: Size;
  readonly qscale: number;
}

const SHRINK_STEP = 0.75;

/**
 * The order of tries for one still: every quality step at full size, then (only for
 * pathological content such as pure noise at a large maxSize) the lowest quality at
 * smaller and smaller sizes, down to MIN_STILL_SIZE.
 */
export function jpegAttempts(size: Size): JpegAttempt[] {
  const attempts = JPEG_QSCALES.map((qscale) => ({ size, qscale }));
  const lowest = JPEG_QSCALES.at(-1) ?? 31;
  let longest = Math.max(size.width, size.height);
  while (longest * SHRINK_STEP >= MIN_STILL_SIZE) {
    longest = Math.floor(longest * SHRINK_STEP);
    attempts.push({ size: stillSize(size, longest), qscale: lowest });
  }
  return attempts;
}

export interface JpegSpec extends JpegAttempt {
  readonly path: string;
  /** How to read the stream's colours: platform's `stillColour` of its probe tags. */
  readonly colour: StillColour;
}

/**
 * The reel's colour steps (HDR only), then a scale to the still size that reads the stream's
 * own matrix and range (never ffmpeg's `auto`) and writes full-range BT.601, what JPEG
 * viewers expect.
 */
export function stillFilters(spec: JpegSpec, extraFilters: readonly string[] = []): Filter[] {
  const { width: w, height: h } = spec.size;
  return [
    ...spec.colour.steps.map((step) => filter(step.name, step.args)),
    filter('scale', { w, h, flags: STILL_SCALE_FLAGS, ...spec.colour.scale }),
    ...extraFilters.map((name) => filter(name)),
    filter('format', ['yuv420p']),
  ];
}

/** One frame out as a JPEG on stdout. */
function jpegOutput(spec: JpegSpec, extraFilters: readonly string[]): string[] {
  const graph = new FilterGraphBuilder().chain({ filters: stillFilters(spec, extraFilters) });
  return [
    ...['-vf', graph.build(), '-frames:v', '1', '-an', '-sn', '-dn'],
    ...['-c:v', 'mjpeg', '-q:v', String(spec.qscale), '-f', 'image2pipe', 'pipe:1'],
  ];
}

const seconds = (ms: number): string => (ms / 1000).toFixed(3);
const QUIET = ['-hide_banner', '-nostdin', '-nostats', '-v', 'error'];

/**
 * One still at `atMs`: `-ss` before `-i` seeks to the keyframe before and decodes forward,
 * so the frame is the first one at or after `atMs`. Past the last frame it writes nothing.
 */
export function grabArgs(spec: JpegSpec & { readonly atMs: number }): string[] {
  return [...QUIET, '-ss', seconds(spec.atMs), '-i', spec.path, ...jpegOutput(spec, [])];
}

/** The very last frame: decode the final `windowMs` and take the first frame of it reversed. */
export function lastFrameArgs(spec: JpegSpec & { readonly windowMs: number }): string[] {
  return [
    ...[...QUIET, '-sseof', `-${seconds(spec.windowMs)}`, '-i', spec.path],
    ...jpegOutput(spec, ['reverse']),
  ];
}
