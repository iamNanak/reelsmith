import { isNeutral, mixerMatrix, toneAt, type ColourCorrection } from './auto-colour.js';
import { filter, type Filter } from './filter-graph.js';

const CURVE_POINTS = 9;
const CHANNELS = ['r', 'g', 'b'] as const;

const round = (value: number): number => Number(value.toFixed(4));

/** colorchannelmixer options for the gains and saturation matrix (rr, rg, … bb). */
function mixerArgs(correction: ColourCorrection): Record<string, number> {
  const matrix = mixerMatrix(correction);
  const args: Record<string, number> = {};
  for (const [row, out] of CHANNELS.entries()) {
    for (const [col, from] of CHANNELS.entries()) {
      args[`${out}${from}`] = round(matrix[row]?.[col] ?? 0);
    }
  }
  return args;
}

/** `x/y` points of the tone curve for the `curves` filter's `all` option. */
export function curvePoints(correction: ColourCorrection): string {
  const points: string[] = [];
  for (let i = 0; i < CURVE_POINTS; i += 1) {
    const x = i / (CURVE_POINTS - 1);
    points.push(`${String(round(x))}/${String(round(toneAt(correction, x)))}`);
  }
  return points.join(' ');
}

/**
 * The correction as RGB filters (LGPL `colorchannelmixer` and `curves`); empty when it is
 * neutral, so the graph stays exactly as it was.
 */
export function correctionFilters(correction: ColourCorrection | undefined): Filter[] {
  if (correction === undefined || isNeutral(correction)) return [];
  const tone =
    Math.abs(correction.exposureEv) < 0.005 && Math.abs(correction.contrast - 1) < 0.005
      ? []
      : [filter('curves', { all: curvePoints(correction) })];
  return [filter('colorchannelmixer', mixerArgs(correction)), ...tone];
}
