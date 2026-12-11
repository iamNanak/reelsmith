import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import { draftVideoArgs, type EncoderId } from './encoder-args.js';
import { filter, FilterGraphBuilder, type Filter } from './filter-graph.js';

/** How much of the canvas a draft keeps per side. */
export type DraftScale = 0.25 | 0.5 | 1;

/** Each side × scale, rounded to an even number of pixels (4:2:0 needs even sides). */
export function draftSize(size: CanvasSize, scale: DraftScale): CanvasSize {
  const side = (n: number): number => 2 * Math.round((n * scale) / 2);
  return { width: side(size.width), height: side(size.height) };
}

/**
 * Fragmented MP4 (an init segment, then one fragment per keyframe) so the Studio can append
 * it to a MediaSource buffer.
 */
export const FRAGMENTED_MP4_ARGS: readonly string[] = [
  ...['-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4'],
];

/**
 * Canvas RGBA → draft size, area-averaged, BT.709 limited 4:2:0. Uses only `scale` (in
 * REQUIRED_FILTERS) and `format` (used by every graph), so the toolchain check is unchanged.
 */
export function draftVideoFilters(out: CanvasSize): Filter[] {
  return [
    filter('scale', {
      w: out.width,
      h: out.height,
      flags: 'area',
      out_color_matrix: 'bt709',
      out_range: 'tv',
    }),
    filter('format', ['yuv420p']),
  ];
}

export interface DraftEncoderSpec {
  /** Size of the RGBA frames render writes: the canvas size. */
  readonly size: CanvasSize;
  /** Draft size (draftSize). */
  readonly out: CanvasSize;
  readonly rate: FrameRate;
  readonly encoder: EncoderId;
  readonly partPath: string;
}

/** Rendered RGBA frames on stdin → a silent, downscaled, fragmented H.264 MP4 at `partPath`. */
export function draftEncoderCommand(spec: DraftEncoderSpec): string[] {
  const graph = new FilterGraphBuilder();
  graph.chain({
    inputs: ['0:v:0'],
    filters: draftVideoFilters(spec.out),
    outputs: ['draft_video'],
  });
  const size = `${String(spec.size.width)}x${String(spec.size.height)}`;
  const rate = `${String(spec.rate.num)}/${String(spec.rate.den)}`;
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'error', '-y'],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', size, '-framerate', rate, '-i', 'pipe:0'],
    ...['-filter_complex', graph.build(), '-map', '[draft_video]', '-an'],
    ...draftVideoArgs(spec.encoder, spec.rate),
    ...FRAGMENTED_MP4_ARGS,
    spec.partPath,
  ];
}
