import { colourSteps, type SourceColour } from './colour-steps.js';
import { filter, FilterGraphBuilder } from './filter-graph.js';

/** Side of the square each sampled frame is shrunk to: colour statistics need no detail. */
export const SAMPLE_SIDE = 64;
/** At most this many key frames are read. */
export const MAX_SAMPLES = 24;

export const SAMPLE_FRAME_BYTES = SAMPLE_SIDE * SAMPLE_SIDE * 3;

/**
 * ffmpeg args that decode only key frames (fast), bring them to 8-bit BT.709 like the render
 * chain, shrink them and write packed RGB to stdout, at most MAX_SAMPLES frames.
 */
export function colourSampleArgs(sourcePath: string, colour: SourceColour): string[] {
  const graph = new FilterGraphBuilder();
  graph.chain({
    inputs: ['0:v:0'],
    filters: [
      ...colourSteps(colour).filters,
      filter('scale', { w: SAMPLE_SIDE, h: SAMPLE_SIDE, flags: 'area', in_color_matrix: 'bt709' }),
      filter('format', ['rgb24']),
    ],
    outputs: ['sample'],
  });
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'error'],
    ...['-skip_frame', 'nokey', '-i', sourcePath],
    ...['-filter_complex', graph.build(), '-map', '[sample]', '-an'],
    ...['-fps_mode', 'passthrough', '-frames:v', String(MAX_SAMPLES)],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
  ];
}
