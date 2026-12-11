import { colourSteps, type SourceColour } from './colour-steps.js';
import { coverFit, type Size } from './cover-fit.js';
import { filter, FilterGraphBuilder, type Filter } from './filter-graph.js';

export type BrollFit = 'cover' | 'contain';

/** One B-roll clip window, read as RGBA frames on the reel's frame grid. */
export interface BrollClipRequest {
  readonly path: string;
  /** Where in the clip the window starts; 0 when absent; ignored when `loop`. */
  readonly trimStartMs: number;
  /** The reel's frame rate: output frame k is clip time trimStart + k × den/num. */
  readonly rate: { readonly num: number; readonly den: number };
  /** Output frames wanted (the window plus any hold range). */
  readonly frames: number;
  readonly box: Size;
  readonly mode: BrollFit;
  /** 0..1 within the overflow, cover only; default the centre. */
  readonly focus?: { readonly x: number; readonly y: number };
  /** Animated GIF/WebP: play over and over instead of holding the last frame. */
  readonly loop: boolean;
  readonly signal?: AbortSignal;
}

export interface BrollClipSpec extends Omit<BrollClipRequest, 'signal'> {
  readonly colour: SourceColour;
  /** Probed display size (ffmpeg auto-rotates before the graph, so this is upright). */
  readonly display: Size;
}

/**
 * The frames' size. Cover: exactly the box. Contain: the clip scaled to fit inside the box,
 * aspect kept, each side rounded to the nearest whole pixel (at least 1, at most the box);
 * no padding, so render places the smaller image itself.
 */
export function brollClipSize(display: Size, box: Size, mode: BrollFit): Size {
  if (mode === 'cover') return { width: box.width, height: box.height };
  const scale = Math.min(box.width / display.width, box.height / display.height);
  const side = (value: number, limit: number): number =>
    Math.min(limit, Math.max(1, Math.round(value * scale)));
  return { width: side(display.width, box.width), height: side(display.height, box.height) };
}

function fitFilters(spec: BrollClipSpec): Filter[] {
  if (spec.mode === 'contain') {
    const size = brollClipSize(spec.display, spec.box, 'contain');
    return [
      filter('scale', { w: size.width, h: size.height, flags: 'lanczos' }),
      filter('setsar', ['1']),
    ];
  }
  const fit = coverFit(spec.display, spec.box);
  const focus = spec.focus ?? { x: 0.5, y: 0.5 };
  return [
    filter('scale', { w: fit.scaleWidth, h: fit.scaleHeight, flags: 'lanczos' }),
    filter('crop', {
      w: spec.box.width,
      h: spec.box.height,
      x: Math.floor((fit.scaleWidth - spec.box.width) * focus.x),
      y: Math.floor((fit.scaleHeight - spec.box.height) * focus.y),
    }),
    filter('setsar', ['1']),
  ];
}

/**
 * fps grid → hold (repeat the last frame forever; `-frames:v` stops it) → colour to 8-bit
 * BT.709 at clip size → fit to the box → RGBA. A loop needs no hold: its input never ends.
 */
function clipGraph(spec: BrollClipSpec): string {
  const filters = [
    filter('fps', { fps: `${String(spec.rate.num)}/${String(spec.rate.den)}` }),
    ...(spec.loop ? [] : [filter('tpad', { stop_mode: 'clone', stop: -1 })]),
    ...colourSteps(spec.colour).filters,
    ...fitFilters(spec),
    filter('format', ['rgba']),
  ];
  return new FilterGraphBuilder().chain({ filters }).build();
}

function startArgs(spec: BrollClipSpec): string[] {
  if (spec.loop) return ['-stream_loop', '-1'];
  return spec.trimStartMs > 0 ? ['-ss', String(spec.trimStartMs / 1000)] : [];
}

/**
 * ffmpeg argv for one clip window: exactly `frames` RGBA frames of `brollClipSize` on
 * stdout, muted. `0:V:0` is the first video stream that is not cover art, the one the probe
 * describes. Trim seeks before `-i` (accurate seek, so frame 0 is the trim point); a loop
 * replays the input (`-stream_loop -1`) from its start. `-filter_threads 1`: the dithered
 * colour step (10-bit / HDR clips) differs run to run when sliced across threads, and the
 * engine must draw the same pixels every time.
 */
export function brollClipCommand(spec: BrollClipSpec): string[] {
  const start = startArgs(spec);
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'error', ...start, '-i', spec.path],
    ...['-map', '0:V:0', '-filter_threads', '1', '-vf', clipGraph(spec)],
    ...['-an', '-frames:v', String(spec.frames)],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
  ];
}
