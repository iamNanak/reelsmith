/**
 * Where the beats of a steady track fall: the tempo near a known estimate, refined, and the
 * time of the first beat. A comb of beat positions is slid over the onset envelope
 * (`onsetEnvelope`); the tempo and phase whose teeth land on the most onset energy win. Pure.
 */
import { clamp, roundTo } from './stats.js';
import { DEFAULT_TEMPO, onsetEnvelope, type Pcm } from './tempo.js';

export interface BeatGridOptions {
  /** The tempo estimate to refine (`estimateTempo`, or a catalogue's bpm). */
  readonly bpm: number;
  /** How far from `bpm` to search, as a fraction (0.02 = ±2 %). */
  readonly searchFraction?: number;
  /** Samples per envelope frame (default 256); a small hop gives a finer phase. */
  readonly hop?: number;
}

export interface BeatGrid {
  /** The refined tempo, at the same octave as the estimate. */
  readonly bpm: number;
  /** Time of the first beat from the start of the audio, under one beat long. */
  readonly firstBeatMs: number;
  /** Onset energy on the beats over the average, 1 = no beat; above 1.5 is a clear grid. */
  readonly strength: number;
}

const BPM_STEP = 0.02;
const PHASE_STEP = 0.25;

/** Linear interpolation into the envelope; 0 outside it. */
function at(envelope: readonly number[], position: number): number {
  const index = Math.floor(position);
  const t = position - index;
  return (envelope[index] ?? 0) * (1 - t) + (envelope[index + 1] ?? 0) * t;
}

interface Comb {
  readonly period: number;
  readonly phase: number;
  readonly score: number;
}

/** Mean envelope on the comb teeth `phase + k × period`. */
function combScore(envelope: readonly number[], period: number, phase: number): number {
  let sum = 0;
  let teeth = 0;
  for (let position = phase; position < envelope.length - 1; position += period) {
    sum += at(envelope, position);
    teeth += 1;
  }
  return teeth > 0 ? sum / teeth : 0;
}

function bestPhase(envelope: readonly number[], period: number): Comb {
  let best: Comb = { period, phase: 0, score: -Infinity };
  for (let phase = 0; phase < period; phase += PHASE_STEP) {
    const score = combScore(envelope, period, phase);
    if (score > best.score) best = { period, phase, score };
  }
  return best;
}

function bestComb(envelope: readonly number[], periods: readonly number[]): Comb {
  let best: Comb = { period: periods[0] ?? 1, phase: 0, score: -Infinity };
  for (const period of periods) {
    const comb = bestPhase(envelope, period);
    if (comb.score > best.score) best = comb;
  }
  return best;
}

function candidatePeriods(bpm: number, fraction: number, framesPerSecond: number): number[] {
  const periods: number[] = [];
  for (let b = bpm * (1 - fraction); b <= bpm * (1 + fraction) + 1e-9; b += BPM_STEP) {
    periods.push((60 * framesPerSecond) / b);
  }
  return periods;
}

/** The tempo near `options.bpm` and the first beat's time; undefined for silence or no audio. */
export function measureBeatGrid(pcm: Pcm, options: BeatGridOptions): BeatGrid | undefined {
  const tempo = { ...DEFAULT_TEMPO, hop: options.hop ?? DEFAULT_TEMPO.hop };
  const framesPerSecond = pcm.sampleRate / tempo.hop;
  const envelope = onsetEnvelope(pcm, tempo);
  const mean = envelope.reduce((sum, value) => sum + value, 0) / Math.max(1, envelope.length);
  if (!(options.bpm > 0) || mean <= 0) return undefined;
  const fraction = clamp(options.searchFraction ?? 0.02, 0, 0.2);
  const comb = bestComb(envelope, candidatePeriods(options.bpm, fraction, framesPerSecond));
  // Envelope frame i covers samples [i × hop, (i + 1) × hop): an onset there is mid-frame.
  const periodMs = (comb.period * 1000) / framesPerSecond;
  const firstBeatMs = (((comb.phase + 0.5) * 1000) / framesPerSecond) % periodMs;
  return {
    bpm: roundTo((60 * framesPerSecond) / comb.period, 2),
    firstBeatMs: Math.round(firstBeatMs),
    strength: roundTo(comb.score / mean, 2),
  };
}
