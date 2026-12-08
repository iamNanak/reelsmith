import { filter, type Filter, type FilterGraphBuilder } from './filter-graph.js';
import { buildGradeRanges, type LutRange } from './grade-ranges.js';

/** A colour grade ready for the graph: a resolved .cube file and how much of it to use. */
export interface LutGrade {
  readonly lutPath: string;
  /** 0 = the source untouched, 1 = the full LUT; in between, a linear mix of the two. */
  readonly strength: number;
  /** Looks over spans of words, on the output frame grid, laid over the base in order. */
  readonly ranges?: readonly LutRange[];
}

/** True when the grade changes any pixel (strength 0 and no ranges adds no filters at all). */
export function isVisibleGrade(grade: LutGrade | undefined): grade is LutGrade {
  return grade !== undefined && (grade.strength > 0 || (grade.ranges?.length ?? 0) > 0);
}

/**
 * 8-bit BT.709 YUV → planar RGB. lut3d and blend work in RGB; the explicit matrix stops
 * swscale from guessing BT.601 for untagged frames. The range comes from the frame.
 */
export function yuvToRgbFilters(): Filter[] {
  return [filter('scale', { in_color_matrix: 'bt709' }), filter('format', ['gbrp'])];
}

/** Planar RGB → the chain's output format (BT.709 limited range for H.264, or RGBA). */
export function rgbToOutputFilters(pixelFormat: 'yuv420p' | 'rgba'): Filter[] {
  if (pixelFormat === 'rgba') return [filter('format', ['rgba'])];
  return [
    filter('scale', { out_color_matrix: 'bt709', out_range: 'tv' }),
    filter('format', ['yuv420p']),
  ];
}

const lut3d = (grade: LutGrade): Filter =>
  filter('lut3d', { file: grade.lutPath, interp: 'tetrahedral' });

/**
 * Applies the base LUT to the RGB pad `input`, then any ranges over it. Full strength is lut3d alone; partial strength splits
 * the picture, grades one copy and blends it over the other (`normal` mode with opacity =
 * strength: out = graded × s + source × (1 − s)). Returns the graded pad label.
 */
export function buildGrade(graph: FilterGraphBuilder, input: string, grade: LutGrade): string {
  const base = grade.strength > 0 ? buildBaseGrade(graph, input, grade) : input;
  return buildGradeRanges(graph, base, grade.ranges ?? []);
}

function buildBaseGrade(graph: FilterGraphBuilder, input: string, grade: LutGrade): string {
  const out = graph.label('graded');
  if (grade.strength >= 1) {
    graph.chain({ inputs: [input], filters: [lut3d(grade)], outputs: [out] });
    return out;
  }
  const [source, toGrade, lut] = [graph.label('src'), graph.label('tograde'), graph.label('lut')];
  graph.chain({ inputs: [input], filters: [filter('split', [2])], outputs: [source, toGrade] });
  graph.chain({ inputs: [toGrade], filters: [lut3d(grade)], outputs: [lut] });
  graph.chain({
    inputs: [lut, source],
    filters: [filter('blend', { all_mode: 'normal', all_opacity: grade.strength })],
    outputs: [out],
  });
  return out;
}
