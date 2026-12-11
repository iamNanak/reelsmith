import { join } from 'node:path';
import type { ShotScanner as AnalyzeShotScanner } from '@reelsmith/analyze';
import { ok } from '@reelsmith/schema';
import type { ShotScanner } from '../../ports/shot-scanner.port.js';

/** ShotScanner on analyze's scanner; shots.json lives in the analysis folder. */
export function createRealShotScanner(engine: AnalyzeShotScanner, workDir: string): ShotScanner {
  return {
    scan: async ({ clipPath, analysisId, durationMs, onProgress, signal }) => {
      const scanned = await engine.scan({
        input: clipPath,
        dir: join(workDir, analysisId),
        durationMs,
        ...(onProgress === undefined ? {} : { onProgress }),
        ...(signal === undefined ? {} : { signal }),
      });
      return scanned.ok ? ok(scanned.value.shots) : scanned;
    },
  };
}
