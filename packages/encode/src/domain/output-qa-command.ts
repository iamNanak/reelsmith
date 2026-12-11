import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import { barSampleSize, BAR_SAMPLES } from './bar-sample.js';
import { filter, FilterGraphBuilder } from './filter-graph.js';
import type { FrameSpan } from './frame-spans.js';
import { frameToMs, SAMPLE_RATE } from './rational.js';

/**
 * One ffmpeg pass over a finished reel: black and silent stretches and each frame's difference
 * to the one before go to stderr, a few small gray frames (for bar detection) to stdout, and,
 * when the reel has cuts, the peak level of the source audio either side of every cut. The cut
 * check reads the source, not the reel: music and sound effects would hide a clipped word.
 */

/** Audio measured on each side of a cut (the ±60 ms a clipped word shows up in). */
const EDGE_MS = 60;
/** Peaks are read in chunks of this many samples (10 ms at 48 kHz). */
export const CHUNK_SAMPLES = 480;
/** Quieter than this for SILENCE_MIN_S counts as a silent stretch. */
const SILENCE_DB = -50;
const SILENCE_MIN_S = 1.5;
/** Per-frame metadata key: the mean absolute difference to the previous frame, in % of full scale. */
export const FRAME_DIFF_KEY = 'lavfi.scd.mafd';
export const PEAK_KEY = 'lavfi.astats.Overall.Peak_level';
/** blackdetect reports stretches this long or longer; the thresholds sit in output-qa.ts. */
const BLACK_MIN_S = 0.04;
/** Longest edge of the detect copy: decoding is the cost, scaling down makes the rest cheap. */
const DETECT_EDGE = 480;

/** One side of a cut, as a window of source samples (48 kHz, from the source's first sample). */
export interface CutEdge {
  /** Where the cut sits in the reel, in ms. */
  readonly cutMs: number;
  readonly side: 'out' | 'in';
  readonly startSample: number;
  readonly endSample: number;
}

/**
 * The edges of every real cut: the end of one kept span and the start of the next. Spans that
 * continue the source without a gap are one shot, not a cut.
 */
export function cutEdges(spans: readonly FrameSpan[], rate: FrameRate): CutEdge[] {
  const window = (EDGE_MS * SAMPLE_RATE) / 1000;
  return spans.slice(1).flatMap((span, i) => {
    const prev = spans[i];
    if (prev === undefined || prev.endFrame === span.startFrame) return [];
    const cutMs = frameToMs(span.outputStartFrame, rate);
    const outEnd = prev.sourceStartSample + prev.sampleCount;
    const outLen = Math.min(window, prev.sampleCount);
    const inLen = Math.min(window, span.sampleCount);
    return [
      { cutMs, side: 'out' as const, startSample: outEnd - outLen, endSample: outEnd },
      {
        cutMs,
        side: 'in' as const,
        startSample: span.sourceStartSample,
        endSample: span.sourceStartSample + inLen,
      },
    ];
  });
}

export interface OutputQaSpec {
  readonly reelPath: string;
  /** The reel's picture size. */
  readonly size: CanvasSize;
  readonly durationMs: number;
  /** The clip the reel was cut from, when it has audio and the reel has cuts. */
  readonly source?: { readonly path: string; readonly edges: readonly CutEdge[] };
}

/** Chunk index ranges (inclusive) covering the edges, merged where they touch. */
export function edgeChunks(edges: readonly CutEdge[]): [number, number][] {
  const ranges = edges
    .map((e): [number, number] => [
      Math.floor(e.startSample / CHUNK_SAMPLES),
      Math.floor((e.endSample - 1) / CHUNK_SAMPLES),
    ])
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last !== undefined && range[0] <= last[1] + 1) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

const even = (v: number): number => Math.max(2, 2 * Math.round(v / 2));

function detectSize(size: CanvasSize): CanvasSize {
  const scale = Math.min(1, DETECT_EDGE / Math.max(size.width, size.height));
  return { width: even(size.width * scale), height: even(size.height * scale) };
}

function videoChains(graph: FilterGraphBuilder, spec: OutputQaSpec): void {
  const small = detectSize(spec.size);
  const bars = barSampleSize(spec.size);
  graph.chain({ inputs: ['0:v:0'], filters: [filter('split', [2])], outputs: ['qa', 'bs'] });
  graph.chain({
    inputs: ['qa'],
    filters: [
      filter('scale', { w: small.width, h: small.height }),
      filter('format', ['gray']),
      filter('blackdetect', { d: BLACK_MIN_S }),
      // Not freezedetect: animated captions over a frozen speaker reset its timer every word.
      // scdet's threshold 100 never flags a scene change; only its per-frame difference is used.
      filter('scdet', { threshold: 100 }),
      filter('metadata', { mode: 'print', key: FRAME_DIFF_KEY }),
      filter('nullsink'),
    ],
  });
  graph.chain({
    inputs: ['bs'],
    filters: [
      filter('fps', { fps: BAR_SAMPLES / Math.max(spec.durationMs / 1000, 0.1) }),
      filter('scale', { w: bars.width, h: bars.height }),
      filter('format', ['gray']),
    ],
    outputs: ['bars'],
  });
}

function edgeChains(graph: FilterGraphBuilder, edges: readonly CutEdge[]): void {
  const select = edgeChunks(edges)
    .map(([a, b]) => `between(n,${String(a)},${String(b)})`)
    .join('+');
  graph.chain({
    inputs: ['1:a:0'],
    filters: [
      filter('aresample', [SAMPLE_RATE]),
      filter('asetpts', ['PTS-STARTPTS']),
      filter('asplit', [2]),
    ],
    outputs: ['ref', 'edge'],
  });
  graph.chain({ inputs: ['ref'], filters: [filter('volumedetect'), filter('anullsink')] });
  graph.chain({
    inputs: ['edge'],
    filters: [
      filter('asetnsamples', { n: CHUNK_SAMPLES }),
      filter('aselect', [select]),
      filter('astats', {
        metadata: 1,
        reset: 1,
        measure_perchannel: 'none',
        measure_overall: 'Peak_level',
      }),
      filter('ametadata', { mode: 'print', key: PEAK_KEY }),
      filter('anullsink'),
    ],
  });
}

/** The source is read only up to the last edge, so a long clip costs little. */
function sourceInput(source: NonNullable<OutputQaSpec['source']>): string[] {
  const lastSample = Math.max(...source.edges.map((e) => e.endSample));
  const seconds = lastSample / SAMPLE_RATE + 0.1;
  return ['-t', seconds.toFixed(3), '-i', source.path];
}

/** ffmpeg argv for the pass; log level `info` because the detect filters log there. */
export function outputQaArgs(spec: OutputQaSpec): string[] {
  const graph = new FilterGraphBuilder();
  videoChains(graph, spec);
  graph.chain({
    inputs: ['0:a:0'],
    filters: [
      filter('silencedetect', { n: `${String(SILENCE_DB)}dB`, d: SILENCE_MIN_S }),
      filter('anullsink'),
    ],
  });
  const source =
    spec.source !== undefined && spec.source.edges.length > 0 ? spec.source : undefined;
  if (source !== undefined) edgeChains(graph, source.edges);
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'info', '-i', spec.reelPath],
    ...(source === undefined ? [] : sourceInput(source)),
    // No -frames:v: stopping the bar output early would stop the detect chains with it.
    ...['-filter_complex', graph.build(), '-map', '[bars]'],
    ...['-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
  ];
}
