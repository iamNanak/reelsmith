import { filter, type Filter } from './filter-graph.js';

/** How hard the voice clean-up works. `off` is the absence of a strength. */
export type EnhanceStrength = 'light' | 'standard' | 'strong';

/**
 * afftdn delays its output by half its 50 ms FFT window (1200 samples at 48 kHz) while keeping
 * the sample count, so the last 25 ms are lost and speech lands 25 ms late. Measured on ffmpeg
 * 9.1 by cross-correlating speech in and out.
 */
export const AFFTDN_LATENCY_SAMPLES = 1200;

interface Recipe {
  readonly highpassHz: number;
  /** afftdn's most noise reduction, dB. Past about 18 the voice turns watery. */
  readonly denoiseDb: number;
  readonly presenceDb: number;
  readonly deessIntensity: number;
  readonly ratio: number;
  readonly thresholdDb: number;
}

const RECIPES: Readonly<Record<EnhanceStrength, Recipe>> = {
  light: {
    highpassHz: 70,
    denoiseDb: 8,
    presenceDb: 1.5,
    deessIntensity: 0.6,
    ratio: 1.5,
    thresholdDb: -18,
  },
  standard: {
    highpassHz: 80,
    denoiseDb: 12,
    presenceDb: 2.5,
    deessIntensity: 0.7,
    ratio: 2,
    thresholdDb: -20,
  },
  // More denoise, not more squash: a higher ratio's makeup gain lifts the noise between words.
  strong: {
    highpassHz: 90,
    denoiseDb: 18,
    presenceDb: 3,
    deessIntensity: 0.8,
    ratio: 2.5,
    thresholdDb: -20,
  },
};

function dbToLinear(db: number): number {
  return Number((10 ** (db / 20)).toFixed(6));
}

/** Noise reduction with its latency taken back out, so the sample count and sync are exact. */
function denoise(nr: number): Filter[] {
  return [
    filter('apad', { pad_len: AFFTDN_LATENCY_SAMPLES }),
    filter('afftdn', { nr, nf: -50, tn: 1 }),
    filter('atrim', { start_sample: AFFTDN_LATENCY_SAMPLES }),
    filter('asetpts', ['N/SR/TB']),
  ];
}

/**
 * The voice clean-up for cut speech at 48 kHz: rumble cut, adaptive denoise, a presence lift
 * around 3 kHz, slow soft-knee compression (slow attack and release so the level never
 * audibly pumps), then de-essing last, because compression lifts the quieter "s" sounds
 * (+2.7 dB in 5–9 kHz on the avatar clip at ratio 2). Loudness is set afterwards as usual.
 */
export function enhanceFilters(strength: EnhanceStrength): Filter[] {
  const r = RECIPES[strength];
  return [
    filter('highpass', { f: r.highpassHz }),
    ...denoise(r.denoiseDb),
    filter('equalizer', { f: 3000, t: 'o', w: 1, g: r.presenceDb }),
    filter('acompressor', {
      threshold: dbToLinear(r.thresholdDb),
      ratio: r.ratio,
      attack: 20,
      release: 250,
      knee: 4,
    }),
    filter('deesser', { i: r.deessIntensity }),
  ];
}

/** Below this the voice is silence; leveling it would only lift noise. */
const SILENT_LUFS = -70;
const MAX_MAKEUP_DB = 12;

/**
 * The gain that brings the cleaned voice back to the loudness it had before (integrated
 * LUFS of each, measured alone), rounded to 0.1 dB and kept within ±12 dB.
 */
export function makeupGainDb(loudness: { readonly dry: number; readonly wet: number }): number {
  const { dry, wet } = loudness;
  if (!Number.isFinite(dry) || !Number.isFinite(wet) || Math.min(dry, wet) < SILENT_LUFS) return 0;
  const gain = Math.min(MAX_MAKEUP_DB, Math.max(-MAX_MAKEUP_DB, dry - wet));
  return Math.round(gain * 10) / 10;
}
