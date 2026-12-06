import type { FrameRate } from '@reelsmith/schema';
import {
  colourSteps,
  type ColourWarning,
  type HdrStrategy,
  type SourceColour,
} from './colour-steps.js';
import { coverFitFilters, REEL_SIZE } from './cover-fit.js';
import { filter, type Filter, type FilterGraphBuilder } from './filter-graph.js';
import type { FrameSpanPlan } from './frame-spans.js';
import type { VideoFacts } from './probe-facts.js';
import { renderExpr, selectExpr } from './select-expr.js';

const TRANSFERS: Readonly<Record<string, SourceColour['transfer']>> = {
  'arib-std-b67': 'hlg',
  smpte2084: 'pq',
};

export function sourceColourOf(video: VideoFacts): SourceColour {
  const transfer =
    video.colorTransfer === undefined ? 'sdr' : (TRANSFERS[video.colorTransfer] ?? 'sdr');
  return { matrix: video.colorSpace, transfer, bitDepth: video.bitDepth, height: video.height };
}

/**
 * Puts frames on the shared grid, keeps the span frames and renumbers them. The person
 * mask goes through these same filters, so mask frame k always matches video frame k.
 */
export function frameGridFilters(plan: FrameSpanPlan, rate: FrameRate): Filter[] {
  const { num, den } = rate;
  return [
    filter('fps', { fps: `${String(num)}/${String(den)}` }),
    filter('select', [renderExpr(selectExpr(plan.spans))]),
    filter('setpts', [`N*${String(den)}/${String(num)}/TB`]),
  ];
}

export interface VideoChainSpec {
  readonly input: string;
  readonly plan: FrameSpanPlan;
  readonly rate: FrameRate;
  readonly video: VideoFacts;
  /** yuv420p for direct H.264 encode; rgba for frames handed to render. */
  readonly pixelFormat: 'yuv420p' | 'rgba';
  readonly hdr?: HdrStrategy;
}

/**
 * Source video → reel frames:
 * 1. `fps` puts every frame on the one shared grid (VFR phones, 1000/1 or 359/12 clips);
 * 2. `select` keeps exactly the span frames by frame number, `setpts` renumbers them;
 * 3. colour to 8-bit BT.709 at source size; 4. cover-fit to 1080×1920; 5. pixel format.
 * ffmpeg auto-rotates before the graph, so `video.display*` is the size to fit.
 */
export function buildVideoChain(
  graph: FilterGraphBuilder,
  spec: VideoChainSpec,
): { label: string; warnings: readonly ColourWarning[] } {
  const colour = colourSteps(
    sourceColourOf(spec.video),
    spec.hdr === undefined ? {} : { hdr: spec.hdr },
  );
  const display = { width: spec.video.displayWidth, height: spec.video.displayHeight };
  const label = graph.label('video');
  graph.chain({
    inputs: [spec.input],
    filters: [
      ...frameGridFilters(spec.plan, spec.rate),
      ...colour.filters,
      ...coverFitFilters(display, REEL_SIZE),
      filter('format', [spec.pixelFormat]),
    ],
    outputs: [label],
  });
  return { label, warnings: colour.warnings };
}
