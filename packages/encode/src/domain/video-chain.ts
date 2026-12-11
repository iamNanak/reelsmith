import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import {
  colourSteps,
  type ColourWarning,
  type HdrStrategy,
  type SourceColour,
} from './colour-steps.js';
import type { ColourCorrection } from './auto-colour.js';
import { correctionFilters } from './auto-colour-chain.js';
import { coverFitFilters } from './cover-fit.js';
import type { CropPath } from './crop-path.js';
import { buildFillChain } from './fill-chain.js';
import type { Fill } from './fill-frame.js';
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
export function frameGridFilters(plan: FrameSpanPlan, rate: FrameRate, holdFrames = 0): Filter[] {
  const { num, den } = rate;
  return [
    filter('fps', { fps: `${String(num)}/${String(den)}` }),
    // Repeats the last grid frame when kept frames run past the stream's end (see holdFrames).
    ...(holdFrames > 0 ? [filter('tpad', { stop_mode: 'clone', stop: holdFrames })] : []),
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
  /** Auto colour correction, in RGB before the grade; neutral or absent adds no filter. */
  readonly correction?: ColourCorrection;
  /** Grid frames to hold at the end when the video is shorter than the kept range. */
  readonly holdFrames?: number;
  /** Auto-reframe: the crop follows this path instead of the centre (reframePath). */
  readonly reframe?: CropPath;
  /** Barred source: blur-fill instead of the cover fit (`reframe` is then unused). */
  readonly fill?: Fill;
  /** A draft window's grid (windowGridFilters); replaces frameGridFilters in the head. */
  readonly grid?: readonly Filter[];
}

/**
 * Source video → reel frames:
 * 1. `fps` puts every frame on the one shared grid (VFR phones, 1000/1 or 359/12 clips);
 * 2. `select` keeps exactly the span frames by frame number, `setpts` renumbers them;
 * 3. colour to 8-bit BT.709 at source size; 4. cover-fit to the canvas (blur-fill for a
 * barred source, as its own sub-graph); 5. the grade, if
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
  const head = [
    // The tail hold sits in the shared part, so every canvas and grade path gets it.
    ...(spec.grid ?? frameGridFilters(spec.plan, spec.rate, spec.holdFrames)),
    ...colour.filters,
  ];
  const parts = shapedParts(graph, { spec, head });
  const corrected = correctionFilters(spec.correction);
  const label =
    isVisibleGrade(spec.grade) || corrected.length > 0
      ? gradedChain(graph, { ...parts, grade: spec.grade, corrected })
      : plainChain(graph, parts);
  return { label, warnings: colour.warnings };
}

interface ChainParts {
  readonly spec: VideoChainSpec;
  /** Where the shaped footage chain starts: the source pad, or the fill sub-graph's output. */
  readonly input: string;
  readonly shaped: readonly Filter[];
}

function shapedParts(
  graph: FilterGraphBuilder,
  { spec, head }: { readonly spec: VideoChainSpec; readonly head: readonly Filter[] },
): ChainParts {
  if (spec.fill !== undefined) {
    const input = buildFillChain(graph, {
      input: spec.input,
      head,
      fill: spec.fill,
      canvas: spec.size,
    });
    return { spec, input, shaped: [] };
  }
  const display = { width: spec.video.displayWidth, height: spec.video.displayHeight };
  const shaped = [...head, ...coverFitFilters(display, spec.size, spec.reframe)];
  return { spec, input: spec.input, shaped };
}

function plainChain(graph: FilterGraphBuilder, { spec, input, shaped }: ChainParts): string {
  const label = graph.label('video');
  graph.chain({
    inputs: [input],
    filters: [...shaped, filter('format', [spec.pixelFormat])],
    outputs: [label],
  });
  return label;
}

interface GradeParts {
  readonly grade: LutGrade | undefined;
  /** Correction filters run on the RGB pad before the grade. */
  readonly corrected: readonly Filter[];
}

/** shaped → RGB → correction → grade → output format, as separate chains joined by pad labels. */
function gradedChain(
  graph: FilterGraphBuilder,
  { spec, input, shaped, grade, corrected }: ChainParts & GradeParts,
): string {
  const rgb = graph.label('rgb');
  graph.chain({
    inputs: [input],
    filters: [...shaped, ...yuvToRgbFilters(), ...corrected],
    outputs: [rgb],
  });
  const graded = isVisibleGrade(grade) ? buildGrade(graph, rgb, grade) : rgb;
  const label = graph.label('video');
  graph.chain({
    inputs: [graded],
    filters: rgbToOutputFilters(spec.pixelFormat),
    outputs: [label],
  });
  return label;
}
