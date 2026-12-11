import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import { filter, FilterGraphBuilder } from './filter-graph.js';

export interface OverlayEncoderSpec {
  readonly size: CanvasSize;
  readonly rate: FrameRate;
  readonly partPath: string;
}

/** FFmpeg's own ProRes encoder (LGPL, in every build): 4444 keeps a 16-bit alpha channel. */
const OVERLAY_VIDEO_ENCODER = 'prores_ks';

/**
 * Transparent RGBA frames on stdin → ProRes 4444 with alpha in a QuickTime file, no sound:
 * the graphics layer editors stack over the cut. BT.709 limited range, as the reel.
 */
export function overlayEncoderCommand(spec: OverlayEncoderSpec): string[] {
  const graph = new FilterGraphBuilder();
  graph.chain({
    inputs: ['0:v:0'],
    filters: [
      filter('scale', { out_color_matrix: 'bt709', out_range: 'tv' }),
      filter('format', ['yuva444p10le']),
    ],
    outputs: ['overlay'],
  });
  const size = `${String(spec.size.width)}x${String(spec.size.height)}`;
  const rate = `${String(spec.rate.num)}/${String(spec.rate.den)}`;
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'error', '-y'],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', size, '-framerate', rate, '-i', 'pipe:0'],
    ...['-filter_complex', graph.build(), '-map', '[overlay]', '-an'],
    ...['-c:v', OVERLAY_VIDEO_ENCODER, '-profile:v', '4444', '-alpha_bits', '16'],
    ...['-vendor', 'apl0', '-r', rate, '-fps_mode', 'cfr', '-color_range', 'tv'],
    ...['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
    ...['-f', 'mov', spec.partPath],
  ];
}
