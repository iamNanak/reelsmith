import type { GrayFrame } from './bar-detect.js';
import type { Size } from './cover-fit.js';
import { filter, FilterGraphBuilder } from './filter-graph.js';

/** Sample frames spread over the clip for bar detection. */
export const BAR_SAMPLES = 12;
/** Longest edge of a sample frame: 4 px of a 1920 px frame per sample pixel. */
const SAMPLE_EDGE = 480;

const even = (v: number): number => Math.max(2, 2 * Math.round(v / 2));

/** The gray sample size: the display aspect, longest edge SAMPLE_EDGE (never upscaled). */
export function barSampleSize(display: Size): Size {
  const scale = Math.min(1, SAMPLE_EDGE / Math.max(display.width, display.height));
  return { width: even(display.width * scale), height: even(display.height * scale) };
}

export interface BarSampleSpec {
  readonly sourcePath: string;
  readonly display: Size;
  readonly durationMs: number;
}

/**
 * ffmpeg argv: BAR_SAMPLES small gray frames spread evenly over the clip, raw on stdout. Only
 * keyframes are decoded (`-skip_frame nokey`), so a long clip samples in well under a second.
 */
export function barSampleArgs(spec: BarSampleSpec): string[] {
  const size = barSampleSize(spec.display);
  const seconds = Math.max(spec.durationMs / 1000, 0.1);
  const graph = new FilterGraphBuilder();
  graph.chain({
    inputs: ['0:v:0'],
    filters: [
      filter('fps', { fps: BAR_SAMPLES / seconds }),
      filter('scale', { w: size.width, h: size.height }),
      filter('format', ['gray']),
    ],
    outputs: ['bars'],
  });
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'error', '-skip_frame', 'nokey'],
    ...['-i', spec.sourcePath, '-filter_complex', graph.build(), '-map', '[bars]', '-an'],
    ...['-frames:v', String(BAR_SAMPLES), '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
  ];
}

/** Raw gray stdout → whole frames (a cut-off tail is dropped). */
export function grayFrames(stdout: Uint8Array, size: Size): GrayFrame[] {
  const bytes = size.width * size.height;
  const count = Math.floor(stdout.length / bytes);
  return Array.from({ length: count }, (_, k) => ({
    ...size,
    data: stdout.subarray(k * bytes, (k + 1) * bytes),
  }));
}
