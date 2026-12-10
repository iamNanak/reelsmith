import { engineError, err, ok } from '@reelsmith/schema';
import type { LoudnessScanner } from '../../ports/clip-signals.port.js';

const STEP_MS = 50;

/** A voice around -20 dBFS that rises and falls every few seconds; no files. Deterministic. */
export function createFakeLoudnessScanner(): LoudnessScanner {
  return {
    scan: ({ durationMs, signal }) => {
      if (signal?.aborted === true) {
        return Promise.resolve(err(engineError('ABORTED', 'Loudness scan was cancelled.')));
      }
      const steps = Math.floor(durationMs / STEP_MS);
      const db = Array.from({ length: steps }, (_, i) => Math.round(-20 + 6 * Math.sin(i / 9)));
      return Promise.resolve(ok({ stepMs: STEP_MS, db }));
    },
  };
}
