import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { filter, type Filter } from './filter-graph.js';
import { SAMPLE_RATE } from './rational.js';

/**
 * Reel loudness target: −14 LUFS integrated (what Instagram/TikTok/YouTube normalise to).
 * True peak aims at −2 dBTP so that after AAC encoding the file still stays at or under
 * −1 dBTP. AAC overshoots most on quiet speech that loudnorm had to limit hard to reach
 * −14 LUFS: a −21.9 LUFS source limited to exactly −1.5 dBTP came out at −0.7 dBTP after
 * aac_at 192k (P1-G), so 0.5 dB of headroom was not enough.
 */
export const LOUDNESS_TARGET = { integratedLufs: -14, truePeakDb: -2, lra: 11 } as const;

/** Below this the input is silence; loudnorm would blow up the noise floor. */
const SILENCE_LUFS = -70;
const MAX_LRA = 50;

/** What loudnorm's first (measuring) pass reports. */
export interface LoudnormMeasurement {
  readonly inputI: number;
  readonly inputTp: number;
  readonly inputLra: number;
  readonly inputThresh: number;
  readonly targetOffset: number;
}

const FIELDS = {
  inputI: 'input_i',
  inputTp: 'input_tp',
  inputLra: 'input_lra',
  inputThresh: 'input_thresh',
  targetOffset: 'target_offset',
} as const;

function toNumber(value: unknown): number | undefined {
  if (value === '-inf') return -Infinity;
  if (value === 'inf') return Infinity;
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

const unmeasured = (detail: string): EngineError =>
  engineError(
    'LOUDNESS_UNMEASURED',
    `Could not read the loudness measurement: ${detail}.`,
    'Check that the clip has a readable audio track.',
  );

/** Reads the last JSON block that `loudnorm=print_format=json` writes to stderr. */
export function parseLoudnorm(stderr: string): Result<LoudnormMeasurement, EngineError> {
  const block = stderr.match(/\{[^{}]*"input_i"[^{}]*\}/g)?.at(-1);
  if (block === undefined) return err(unmeasured('no loudnorm output found'));
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(block) as Record<string, unknown>;
  } catch {
    return err(unmeasured('loudnorm output is not valid JSON'));
  }
  const values: Partial<Record<keyof LoudnormMeasurement, number>> = {};
  for (const [key, field] of Object.entries(FIELDS) as [keyof LoudnormMeasurement, string][]) {
    const value = toNumber(json[field]);
    if (value === undefined) return err(unmeasured(`${field} is missing or not a number`));
    values[key] = value;
  }
  return ok(values as LoudnormMeasurement);
}

/** First pass: measure only. Run on the final mix with `-f null`. */
export function loudnormPass1(): Filter {
  const { integratedLufs, truePeakDb, lra } = LOUDNESS_TARGET;
  return filter('loudnorm', { I: integratedLufs, TP: truePeakDb, LRA: lra, print_format: 'json' });
}

/**
 * Second pass: one constant gain (linear mode) computed from the measurement, so speech
 * dynamics are untouched. loudnorm runs at 192 kHz inside and leaves irregular
 * timestamps, so the chain resamples to 48 kHz and renumbers timestamps by sample count
 * (without that, aac_at writes a stream ~100 ms longer than its samples).
 */
export function loudnormPass2(measured: LoudnormMeasurement): Filter[] {
  if (!Number.isFinite(measured.inputI) || measured.inputI < SILENCE_LUFS) return [];
  const { integratedLufs, truePeakDb, lra } = LOUDNESS_TARGET;
  const targetLra = Math.min(MAX_LRA, Math.max(lra, Math.ceil(measured.inputLra)));
  return [
    filter('loudnorm', {
      I: integratedLufs,
      TP: truePeakDb,
      LRA: targetLra,
      measured_I: measured.inputI,
      measured_TP: measured.inputTp,
      measured_LRA: measured.inputLra,
      measured_thresh: measured.inputThresh,
      offset: measured.targetOffset,
      linear: 'true',
    }),
    filter('aresample', [SAMPLE_RATE]),
    filter('asetpts', ['N/SR/TB']),
  ];
}
