/**
 * Auto colour correction from frame statistics: a partial white balance, an exposure nudge,
 * gentle contrast and saturation. Pure. Every step is clamped so a strongly lit scene (a red
 * room, a sunset) is pulled towards neutral, never flattened to grey: the mood stays.
 */

/** Statistics of sampled frames, 8-bit sRGB in. */
export interface ColourStats {
  /** Mean linear-light R, G, B of the usable mid-tones (not black, not clipped). */
  readonly meanLinear: readonly [number, number, number];
  /** Luma percentiles, gamma-encoded 0–1. */
  readonly p02: number;
  readonly p50: number;
  readonly p98: number;
  /** Mean (max − min) / max over usable pixels, 0–1. */
  readonly saturation: number;
  /** Pixels the statistics come from; 0 means nothing usable was seen. */
  readonly pixels: number;
}

/** What to do to the footage, applied in RGB before any grade. */
export interface ColourCorrection {
  /** Per-channel multipliers on gamma-encoded values. */
  readonly gains: readonly [number, number, number];
  /** 1 leaves colour as it is; below 1 calms it, above 1 lifts it. */
  readonly saturation: number;
  /** Exposure change in stops (curve, with a soft shoulder). */
  readonly exposureEv: number;
  /** Mid-tone contrast factor; 1 leaves it. */
  readonly contrast: number;
}

export const NEUTRAL_CORRECTION: ColourCorrection = {
  gains: [1, 1, 1],
  saturation: 1,
  exposureEv: 0,
  contrast: 1,
};

/** How far the white balance moves towards neutral at strength 1 (log space). */
const WB_SHARE = 0.4;
/** No channel moves more than this either way (about a third of a stop). */
const GAIN_MIN = 0.82;
const GAIN_MAX = 1.25;
const TARGET_P50 = 0.42;
const EV_SHARE = 0.5;
const EV_MIN = -0.35;
const EV_MAX = 0.5;
const CONTRAST_MAX = 1.12;
const SAT_MIN = 0.88;
const SAT_MAX = 1.12;
/** Luma weights (BT.709), used in linear light for balance and in gamma for saturation. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export function toLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function toGamma(value: number): number {
  const v = clamp(value, 0, 1);
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
}

function percentile(histogram: readonly number[], total: number, share: number): number {
  const target = total * share;
  let seen = 0;
  for (const [level, count] of histogram.entries()) {
    seen += count;
    if (seen >= target) return level / 255;
  }
  return 1;
}

interface Tally {
  readonly histogram: number[];
  readonly sums: [number, number, number];
  usable: number;
  saturation: number;
}

/** Adds one pixel: luma to the histogram, and to the balance when neither black nor clipped. */
function tallyPixel(tally: Tally, [r, g, b]: readonly [number, number, number]): void {
  const luma = Math.round(LUMA[0] * r + LUMA[1] * g + LUMA[2] * b);
  tally.histogram[luma] = (tally.histogram[luma] ?? 0) + 1;
  const max = Math.max(r, g, b);
  if (max < 12 || max > 250) return;
  tally.usable += 1;
  tally.sums[0] += toLinear(r / 255);
  tally.sums[1] += toLinear(g / 255);
  tally.sums[2] += toLinear(b / 255);
  tally.saturation += (max - Math.min(r, g, b)) / max;
}

/** Statistics of packed 8-bit RGB pixels (`rgb24`). */
export function colourStats(rgb: Uint8Array): ColourStats {
  const tally: Tally = {
    histogram: new Array<number>(256).fill(0),
    sums: [0, 0, 0],
    usable: 0,
    saturation: 0,
  };
  for (let i = 0; i + 2 < rgb.length; i += 3) {
    tallyPixel(tally, [rgb[i] ?? 0, rgb[i + 1] ?? 0, rgb[i + 2] ?? 0]);
  }
  const { histogram, sums, usable } = tally;
  const total = rgb.length / 3;
  const mean = (c: 0 | 1 | 2): number => (usable === 0 ? 0 : sums[c] / usable);
  return {
    meanLinear: [mean(0), mean(1), mean(2)],
    p02: percentile(histogram, total, 0.02),
    p50: percentile(histogram, total, 0.5),
    p98: percentile(histogram, total, 0.98),
    saturation: usable === 0 ? 0 : tally.saturation / usable,
    pixels: usable,
  };
}

/** Partial grey-world balance, luma kept, each channel clamped; as gamma-space gains. */
function balanceGains(stats: ColourStats, strength: number): [number, number, number] {
  const [r, g, b] = stats.meanLinear;
  const grey = LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
  const share = WB_SHARE * strength;
  const raw = [r, g, b].map((mean) => (mean <= 1e-4 ? 1 : (grey / mean) ** share));
  const luma = raw.reduce((sum, gain, c) => sum + gain * (LUMA[c] ?? 0) * ([r, g, b][c] ?? 0), 0);
  const keep = luma <= 0 ? 1 : grey / luma;
  const gains = raw.map((gain) => clamp(gain * keep, GAIN_MIN, GAIN_MAX) ** (1 / 2.2));
  return [gains[0] ?? 1, gains[1] ?? 1, gains[2] ?? 1];
}

function exposureOf(stats: ColourStats, strength: number): number {
  const ratio = toLinear(TARGET_P50) / Math.max(1e-3, toLinear(Math.max(0.02, stats.p50)));
  return clamp(Math.log2(ratio) * EV_SHARE * strength, EV_MIN, EV_MAX);
}

/** Flat footage (a narrow luma range) gets up to 12% more mid-tone contrast. */
function contrastOf(stats: ColourStats, strength: number): number {
  const range = Math.max(0.05, stats.p98 - stats.p02);
  const wanted = clamp(0.85 / range, 1, CONTRAST_MAX);
  return 1 + (wanted - 1) * strength;
}

/** Calms loud colour and lifts dull colour, a little. */
function saturationOf(stats: ColourStats, strength: number): number {
  let wanted = 1;
  if (stats.saturation > 0.55) wanted = clamp(1 - (stats.saturation - 0.55) * 0.4, SAT_MIN, 1);
  if (stats.saturation < 0.2) wanted = clamp(1 + (0.2 - stats.saturation) * 0.8, 1, SAT_MAX);
  return 1 + (wanted - 1) * strength;
}

/** The correction for these statistics at `strength` 0–1 (0 is neutral). */
export function autoCorrection(stats: ColourStats, strength: number): ColourCorrection {
  const s = clamp(strength, 0, 1);
  if (stats.pixels === 0 || s === 0) return NEUTRAL_CORRECTION;
  return {
    gains: balanceGains(stats, s),
    saturation: saturationOf(stats, s),
    exposureEv: exposureOf(stats, s),
    contrast: contrastOf(stats, s),
  };
}

/** The tone curve on gamma-encoded 0–1: exposure in linear light with a soft shoulder, then contrast. */
export function toneAt(correction: ColourCorrection, x: number): number {
  const lifted = toLinear(x) * 2 ** correction.exposureEv;
  const knee = 0.8;
  const shouldered = lifted <= knee ? lifted : knee + 0.2 * (1 - Math.exp(-(lifted - knee) / 0.2));
  const y = toGamma(shouldered);
  const pivot = 0.45;
  return clamp(y + (correction.contrast - 1) * (y - pivot) * 4 * y * (1 - y), 0, 1);
}

/** The 3×3 RGB matrix (rows: out R, G, B): saturation around luma, after the gains. */
export function mixerMatrix(correction: ColourCorrection): number[][] {
  const s = correction.saturation;
  return [0, 1, 2].map((row) =>
    [0, 1, 2].map((col) => {
      const sat = (row === col ? s : 0) + (1 - s) * (LUMA[col] ?? 0);
      return sat * (correction.gains[col] ?? 1);
    }),
  );
}

/** True when the correction would change no pixel worth a filter. */
export function isNeutral(correction: ColourCorrection): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.005;
  return (
    correction.gains.every((gain) => near(gain, 1)) &&
    near(correction.saturation, 1) &&
    near(correction.exposureEv, 0) &&
    near(correction.contrast, 1)
  );
}
