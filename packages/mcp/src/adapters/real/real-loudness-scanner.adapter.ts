import { join } from 'node:path';
import type { LoudnessScanner as AnalyzeLoudnessScanner } from '@reelsmith/analyze';
import { ok } from '@reelsmith/schema';
import type { LoudnessScanner } from '../../ports/clip-signals.port.js';

/** LoudnessScanner on analyze's scanner; loudness.json lives in the analysis folder. */
export function createRealLoudnessScanner(
  engine: AnalyzeLoudnessScanner,
  workDir: string,
): LoudnessScanner {
  return {
    scan: async ({ clipPath, analysisId, durationMs, signal }) => {
      const scanned = await engine.scan({
        input: clipPath,
        dir: join(workDir, analysisId),
        durationMs,
        ...(signal === undefined ? {} : { signal }),
      });
      if (!scanned.ok) return scanned;
      return ok({ stepMs: scanned.value.stepMs, db: scanned.value.db });
    },
  };
}
