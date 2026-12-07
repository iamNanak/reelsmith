/**
 * Music tempo from mono PCM, without a model: an onset envelope (rises in low-band and
 * high-band log energy), then its autocorrelation over the 40–220 bpm lags, weighted towards
 * 120 bpm so a beat is not reported at half or double speed. A steady beat gives a strong
 * autocorrelation peak; speech and silence do not, which is how `present` is decided. Pure.
 */
import { clamp, roundTo } from './stats.js';

export interface TempoOptions {
  /** Samples per envelope frame. */
  readonly hop: number;
  readonly minBpm: number;
  readonly maxBpm: number;
  /** Normalised autocorrelation peak a beat must reach to count as music. */
  readonly minPeriodicity: number;
  /** RMS level (full scale is 1) below which the track is treated as silent. */
  readonly silenceRms: number;
  /** Low band cut-off for the kick-drum band, in Hz. */
  readonly lowBandHz: number;
}

export const DEFAULT_TEMPO: TempoOptions = {
  hop: 256,
  minBpm: 40,
  maxBpm: 220,
  minPeriodicity: 0.3,
  silenceRms: 0.003,
  lowBandHz: 200,
};

export interface Pcm {
  readonly samples: Float32Array;
  readonly sampleRate: number;
}

export interface TempoEstimate {
  readonly present: boolean;
  readonly bpm?: number;
  /** The autocorrelation peak, 0–1: how regular the beat is. */
  readonly periodicity: number;
}

const PRIOR_BPM = 120;
const PRIOR_OCTAVES = 1;

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return samples.length > 0 ? Math.sqrt(sum / samples.length) : 0;
}

function bandEnergies(pcm: Pcm, options: TempoOptions): { low: number[]; high: number[] } {
  const alpha = 1 - Math.exp((-2 * Math.PI * options.lowBandHz) / pcm.sampleRate);
  const low: number[] = [];
  const high: number[] = [];
  let lowState = 0;
  let lowSum = 0;
  let highSum = 0;
  pcm.samples.forEach((sample, index) => {
    lowState += alpha * (sample - lowState);
    lowSum += lowState * lowState;
    highSum += (sample - lowState) ** 2;
    if ((index + 1) % options.hop !== 0) return;
    low.push(Math.log1p((1000 * lowSum) / options.hop));
    high.push(Math.log1p((1000 * highSum) / options.hop));
    lowSum = 0;
    highSum = 0;
  });
  return { low, high };
}

function rise(values: readonly number[], index: number): number {
  return Math.max(0, (values[index] ?? 0) - (values[index - 1] ?? 0));
}

function blur(values: readonly number[]): number[] {
  return values.map(
    (value, index) =>
      0.25 * (values[index - 1] ?? value) + 0.5 * value + 0.25 * (values[index + 1] ?? value),
  );
}

/** Onset strength per envelope frame (sampleRate / hop frames per second). */
export function onsetEnvelope(pcm: Pcm, options: TempoOptions = DEFAULT_TEMPO): number[] {
  const { low, high } = bandEnergies(pcm, options);
  const flux = low.map((_, index) => (index === 0 ? 0 : rise(low, index) + rise(high, index)));
  return blur(blur(flux));
}

/** Autocorrelation of the zero-mean envelope at each lag, divided by its value at lag 0. */
export function normalisedAutocorrelation(envelope: readonly number[], maxLag: number): number[] {
  const mean = envelope.reduce((sum, value) => sum + value, 0) / Math.max(1, envelope.length);
  const centred = envelope.map((value) => value - mean);
  const result: number[] = [];
  for (let lag = 0; lag <= maxLag; lag += 1) {
    let sum = 0;
    for (let index = 0; index + lag < centred.length; index += 1) {
      sum += (centred[index] ?? 0) * (centred[index + lag] ?? 0);
    }
    result.push(sum);
  }
  const zero = result[0] ?? 0;
  return zero > 0 ? result.map((value) => value / zero) : result.map(() => 0);
}

function prior(bpm: number): number {
  return Math.exp(-0.5 * (Math.log2(bpm / PRIOR_BPM) / PRIOR_OCTAVES) ** 2);
}

/** Sub-frame peak position from the parabola through three neighbouring lags. */
function refineLag(ac: readonly number[], lag: number): number {
  const before = ac[lag - 1] ?? 0;
  const at = ac[lag] ?? 0;
  const after = ac[lag + 1] ?? 0;
  const curve = before - 2 * at + after;
  if (curve >= 0) return lag;
  return lag + clamp((0.5 * (before - after)) / curve, -0.5, 0.5);
}

interface LagPick {
  readonly lag: number;
  readonly periodicity: number;
}

interface LagRange {
  readonly from: number;
  readonly to: number;
  readonly framesPerSecond: number;
}

function pickLag(ac: readonly number[], range: LagRange): LagPick {
  let best = range.from;
  let bestScore = -Infinity;
  let periodicity = 0;
  for (let lag = range.from; lag <= range.to; lag += 1) {
    const value = ac[lag] ?? 0;
    periodicity = Math.max(periodicity, value);
    const score = value * prior((60 * range.framesPerSecond) / lag);
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  return { lag: refineLag(ac, best), periodicity };
}

/** Tempo and whether there is a beat at all. */
export function estimateTempo(pcm: Pcm, options: TempoOptions = DEFAULT_TEMPO): TempoEstimate {
  if (rms(pcm.samples) < options.silenceRms) return { present: false, periodicity: 0 };
  const framesPerSecond = pcm.sampleRate / options.hop;
  const from = Math.max(1, Math.floor((60 * framesPerSecond) / options.maxBpm));
  const to = Math.ceil((60 * framesPerSecond) / options.minBpm);
  const envelope = onsetEnvelope(pcm, options);
  if (envelope.length < to * 2) return { present: false, periodicity: 0 };
  const ac = normalisedAutocorrelation(envelope, to + 1);
  const pick = pickLag(ac, { from, to, framesPerSecond });
  const periodicity = roundTo(clamp(pick.periodicity, 0, 1), 3);
  if (periodicity < options.minPeriodicity) return { present: false, periodicity };
  const bpm = clamp((60 * framesPerSecond) / pick.lag, options.minBpm, options.maxBpm);
  return { present: true, bpm: roundTo(bpm, 1), periodicity };
}
