import type { FrameRate, GradeRangeTime } from '@reelsmith/schema';
import { filter, type Filter, type FilterGraphBuilder } from './filter-graph.js';

/**
 * One grade range on the output frame grid. Frames are output frame numbers (after `select`
 * and `setpts`), so they match render's frame clock exactly; no float time is compared.
 */
export interface LutRange {
  readonly lutPath: string;
  /** 0–1: how much of the range's LUT shows at full. */
  readonly strength: number;
  /** First frame of the fade-in (alpha 0 here when there is a fade). */
  readonly fadeInFrom: number;
  /** First frame at full strength (the first kept word's start). */
  readonly fullFrom: number;
  /** First frame of the fade-out (the last kept word's end). */
  readonly fullTo: number;
  /** First frame after the range; nothing of it shows from here on. */
  readonly endBefore: number;
}

/** Frame positions this close to a whole number are treated as exact (float noise). */
const SNAP = 1e-6;

/** The first frame that starts at or after `ms`, the same rule render uses for events. */
function frameAtOrAfter(ms: number, rate: FrameRate): number {
  const position = (ms * rate.num) / (1000 * rate.den);
  const nearest = Math.round(position);
  return Math.abs(position - nearest) < SNAP ? nearest : Math.ceil(position);
}

export interface RangeGrid {
  readonly rate: FrameRate;
  /** Output frames in the reel; ranges are clipped to it. */
  readonly frameCount: number;
}

/** A placed range on the frame grid, or undefined when nothing of it would show. */
export function lutRangeOf(
  time: GradeRangeTime,
  lutPath: string,
  grid: RangeGrid,
): LutRange | undefined {
  const at = (ms: number): number => Math.min(grid.frameCount, frameAtOrAfter(ms, grid.rate));
  const range: LutRange = {
    lutPath,
    strength: time.range.strength,
    fadeInFrom: at(Math.max(0, time.startMs - time.fadeInMs)),
    fullFrom: at(time.startMs),
    fullTo: at(time.endMs),
    endBefore: at(time.endMs + time.fadeOutMs),
  };
  return range.strength > 0 && range.endBefore > range.fadeInFrom ? range : undefined;
}

const window = (range: LutRange): string =>
  `between(n,${String(range.fadeInFrom)},${String(range.endBefore - 1)})`;

/**
 * FFmpeg's `fade` rejects a negative start, so a fade that began before a window (a range
 * shifted by shiftLutRanges) is left out; windowPlan starts the window at any fade under way,
 * so only finished fades are ever negative. Full-render ranges are never negative.
 */
function fades(range: LutRange): Filter[] {
  const fadeIn = range.fadeInFrom >= 0 ? range.fullFrom - range.fadeInFrom : 0;
  const fadeOut = range.fullTo >= 0 ? range.endBefore - range.fullTo : 0;
  return [
    ...(fadeIn > 0 ? [filter('fade', { t: 'in', s: range.fadeInFrom, n: fadeIn, alpha: 1 })] : []),
    ...(fadeOut > 0 ? [filter('fade', { t: 'out', s: range.fullTo, n: fadeOut, alpha: 1 })] : []),
  ];
}

/**
 * The ranges seen from output frame `by` on (a window's first frame): every frame number
 * moves back by `by`, and ranges that end at or before the window's first frame are dropped.
 */
export function shiftLutRanges(ranges: readonly LutRange[], by: number): LutRange[] {
  return ranges
    .filter((range) => range.endBefore - by > 0)
    .map((range) => ({
      ...range,
      fadeInFrom: range.fadeInFrom - by,
      fullFrom: range.fullFrom - by,
      fullTo: range.fullTo - by,
      endBefore: range.endBefore - by,
    }));
}

/**
 * Lays one range over the RGB pad `input`: a graded copy whose alpha is the strength times
 * the fades, overlaid only inside the range's frames (`enable` skips the work elsewhere).
 * Returns the new pad label.
 */
function overlayRange(graph: FilterGraphBuilder, input: string, range: LutRange): string {
  const [keep, toGrade, graded, out] = [
    graph.label('keep'),
    graph.label('tograde'),
    graph.label('ranged'),
    graph.label('rangeout'),
  ];
  graph.chain({ inputs: [input], filters: [filter('split', [2])], outputs: [keep, toGrade] });
  graph.chain({
    inputs: [toGrade],
    filters: [
      filter('format', ['gbrap']),
      filter('lut3d', { file: range.lutPath, interp: 'tetrahedral', enable: window(range) }),
      filter('colorchannelmixer', { aa: range.strength }),
      ...fades(range),
    ],
    outputs: [graded],
  });
  graph.chain({
    inputs: [keep, graded],
    filters: [filter('overlay', { format: 'gbrp', enable: window(range) })],
    outputs: [out],
  });
  return out;
}

/** Every range in order over `input`; later ranges sit on top. Returns the last pad label. */
export function buildGradeRanges(
  graph: FilterGraphBuilder,
  input: string,
  ranges: readonly LutRange[],
): string {
  return ranges.reduce((label, range) => overlayRange(graph, label, range), input);
}
