import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import {
  colourSteps,
  type ColourWarning,
  type HdrStrategy,
  type SourceColour,
} from './colour-steps.js';
import { coverFitFilters } from './cover-fit.js';
import { filter, type Filter, type FilterGraphBuilder } from './filter-graph.js';
import type { FrameSpanPlan } from './frame-spans.js';
import {
  buildGrade,
  isVisibleGrade,
  rgbToOutputFilters,
  yuvToRgbFilters,
  type LutGrade,
} from './grade-chain.js';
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
  /** Output canvas size, from schema's `canvasSize`. */
  readonly size: CanvasSize;
  /** yuv420p for direct H.264 encode; rgba for frames handed to render. */
  readonly pixelFormat: 'yuv420p' | 'rgba';
  readonly hdr?: HdrStrategy;
  /** Colour look on the footage only (render's captions and graphics are never graded). */
  readonly grade?: LutGrade;
}

/**
 * Source video → reel frames:
 * 1. `fps` puts every frame on the one shared grid (VFR phones, 1000/1 or 359/12 clips);
 * 2. `select` keeps exactly the span frames by frame number, `setpts` renumbers them;
 * 3. colour to 8-bit BT.709 at source size; 4. cover-fit to the canvas; 5. the grade, if
 * any (in RGB); 6. pixel format.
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
  const shaped = [
    ...frameGridFilters(spec.plan, spec.rate),
    ...colour.filters,
    ...coverFitFilters(display, spec.size),
  ];
  const label = isVisibleGrade(spec.grade)
    ? gradedChain(graph, { spec, shaped, grade: spec.grade })
    : plainChain(graph, { spec, shaped });
  return { label, warnings: colour.warnings };
}

interface ChainParts {
  readonly spec: VideoChainSpec;
  readonly shaped: readonly Filter[];
}

function plainChain(graph: FilterGraphBuilder, { spec, shaped }: ChainParts): string {
  const label = graph.label('video');
  graph.chain({
    inputs: [spec.input],
    filters: [...shaped, filter('format', [spec.pixelFormat])],
    outputs: [label],
  });
  return label;
}

/** shaped → RGB → grade → output format, as separate chains joined by pad labels. */
function gradedChain(
  graph: FilterGraphBuilder,
  { spec, shaped, grade }: ChainParts & { readonly grade: LutGrade },
): string {
  const rgb = graph.label('rgb');
  graph.chain({ inputs: [spec.input], filters: [...shaped, ...yuvToRgbFilters()], outputs: [rgb] });
  const graded = buildGrade(graph, rgb, grade);
  const label = graph.label('video');
  graph.chain({
    inputs: [graded],
    filters: rgbToOutputFilters(spec.pixelFormat),
    outputs: [label],
  });
  return label;
}
