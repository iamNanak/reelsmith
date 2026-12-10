import { z } from 'zod';

/** Written next to the analysis as `<analysisDir>/loudness.json`. */
export const LOUDNESS_FILE = 'loudness.json';
/** Bump when the measure changes: an older loudness.json is then made again. */
export const LOUDNESS_VERSION = 1;
/** 50 ms steps: short enough to follow syllables and gaps, small enough for a 2 h source. */
export const LOUDNESS_STEP_MS = 50;
/** Loudness needs no more than this; decoding at 8 kHz keeps a long source cheap. */
export const LOUDNESS_SAMPLE_RATE = 8_000;
/** Digital silence reads as this, never -Infinity. */
export const LOUDNESS_FLOOR_DB = -90;

export const LoudnessFileSchema = z.strictObject({
  version: z.literal(LOUDNESS_VERSION),
  durationMs: z.number().int().positive(),
  stepMs: z.number().int().positive(),
  /** RMS in dBFS per step, from time 0, rounded to 0.1 dB. */
  db: z.array(z.number()),
});

export type LoudnessFile = z.infer<typeof LoudnessFileSchema>;

const FULL_SCALE = 32768;

const toDb = (power: number): number =>
  Math.max(LOUDNESS_FLOOR_DB, 10 * Math.log10(power / (FULL_SCALE * FULL_SCALE)));

export interface LoudnessMeter {
  /** Signed 16-bit mono samples, in order; a chunk may end mid-step. */
  push(samples: Int16Array): void;
  /** dBFS per whole step measured so far (a partial last step is dropped), 0.1 dB steps. */
  finish(): number[];
}

/** Streams PCM in and keeps one number per step, so memory stays flat on long sources. */
export function createLoudnessMeter(opts: { sampleRate: number; stepMs: number }): LoudnessMeter {
  const perStep = Math.max(1, Math.round((opts.sampleRate * opts.stepMs) / 1000));
  const db: number[] = [];
  let sum = 0;
  let count = 0;
  return {
    push(samples) {
      for (const sample of samples) {
        sum += sample * sample;
        count += 1;
        if (count === perStep) {
          // + 0 turns -0 into 0.
          db.push(Math.round(toDb(sum / perStep) * 10) / 10 + 0);
          sum = 0;
          count = 0;
        }
      }
    },
    finish: () => [...db],
  };
}

/**
 * Mono s16le PCM at LOUDNESS_SAMPLE_RATE on stdout. Gaps in the audio timestamps are filled
 * with silence, so step i is always source time i × step (a joined recording loses seconds
 * otherwise).
 */
export function loudnessArgs(input: string): string[] {
  return [
    ...['-nostdin', '-v', 'error', '-i', input, '-map', '0:a:0', '-vn'],
    ...['-af', 'aresample=async=1:first_pts=0', '-ac', '1'],
    ...['-ar', String(LOUDNESS_SAMPLE_RATE), '-f', 's16le', 'pipe:1'],
  ];
}
