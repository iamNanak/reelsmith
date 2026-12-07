/**
 * Finds caption-like text bands in a downscaled grey frame without OCR. Burned-in captions are
 * bright glyphs with a dark outline or shadow (or dark glyphs on a bright box), so a row that
 * crosses them has many sharp jumps between dark and bright pixels. A band is a run of such rows
 * whose height looks like one or two lines of text. Pure.
 */

/** One 8-bit grey frame, row-major, `width * height` bytes. */
export interface GrayFrame {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
}

export interface TextBand {
  /** Vertical centre: 0 is the top of the frame, 1 the bottom. */
  readonly centerFraction: number;
  readonly heightFraction: number;
  /** Sum of the band's row densities: more text, stronger band. */
  readonly strength: number;
}

export interface TextBandOptions {
  /** Grey-level jump between neighbouring pixels that counts as a glyph edge. */
  readonly jump: number;
  /** The brighter side of a glyph edge must reach this level. */
  readonly bright: number;
  /** Row density above the frame's median row density that marks a text row. */
  readonly minDensity: number;
  /** Gaps between text rows up to this fraction of the height stay in one band (line spacing). */
  readonly maxGapFraction: number;
  readonly minHeightFraction: number;
  readonly maxHeightFraction: number;
}

const DEFAULT_TEXT_BANDS: TextBandOptions = {
  jump: 70,
  bright: 170,
  minDensity: 0.08,
  maxGapFraction: 0.015,
  minHeightFraction: 0.012,
  maxHeightFraction: 0.2,
};

function rowEdges(frame: GrayFrame, y: number, options: TextBandOptions): number {
  const start = y * frame.width;
  let edges = 0;
  for (let x = 0; x + 1 < frame.width; x += 1) {
    const a = frame.pixels[start + x] ?? 0;
    const b = frame.pixels[start + x + 1] ?? 0;
    if (Math.abs(a - b) >= options.jump && Math.max(a, b) >= options.bright) edges += 1;
  }
  return edges;
}

function smooth(values: readonly number[]): number[] {
  return values.map((value, index) => {
    const before = values[index - 1] ?? value;
    const after = values[index + 1] ?? value;
    return (before + value + after) / 3;
  });
}

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Per row: share of pixels that sit on a glyph edge, minus the frame's typical row. */
function rowTextDensity(frame: GrayFrame, options: TextBandOptions = DEFAULT_TEXT_BANDS): number[] {
  const raw: number[] = [];
  for (let y = 0; y < frame.height; y += 1) {
    raw.push(rowEdges(frame, y, options) / Math.max(1, frame.width - 1));
  }
  const background = medianOf(raw);
  return smooth(raw).map((value) => Math.max(0, value - background));
}

interface RowRun {
  readonly from: number;
  readonly to: number;
}

function textRuns(density: readonly number[], options: TextBandOptions): RowRun[] {
  const maxGap = Math.max(1, Math.round(options.maxGapFraction * density.length));
  const runs: RowRun[] = [];
  for (let y = 0; y < density.length; y += 1) {
    if ((density[y] ?? 0) < options.minDensity) continue;
    const last = runs.at(-1);
    if (last !== undefined && y - last.to <= maxGap + 1) {
      runs[runs.length - 1] = { from: last.from, to: y };
    } else {
      runs.push({ from: y, to: y });
    }
  }
  return runs;
}

function toBand(run: RowRun, density: readonly number[]): TextBand {
  const rows = density.length;
  let strength = 0;
  for (let y = run.from; y <= run.to; y += 1) strength += density[y] ?? 0;
  return {
    centerFraction: (run.from + run.to + 1) / 2 / rows,
    heightFraction: (run.to - run.from + 1) / rows,
    strength,
  };
}

/** Every text-like band in the frame, top to bottom. */
export function findTextBands(
  frame: GrayFrame,
  options: TextBandOptions = DEFAULT_TEXT_BANDS,
): TextBand[] {
  const density = rowTextDensity(frame, options);
  return textRuns(density, options)
    .map((run) => toBand(run, density))
    .filter(
      (band) =>
        band.heightFraction >= options.minHeightFraction &&
        band.heightFraction <= options.maxHeightFraction,
    );
}

/** The band with the most text, or undefined when the frame has none. */
export function strongestBand(
  frame: GrayFrame,
  options: TextBandOptions = DEFAULT_TEXT_BANDS,
): TextBand | undefined {
  const bands = findTextBands(frame, options);
  return bands.reduce<TextBand | undefined>(
    (best, band) => (best === undefined || band.strength > best.strength ? band : best),
    undefined,
  );
}
