import { engineError, err, ok } from '@reelsmith/schema';
import type { SceneShot, ShotScanner } from '../../ports/shot-scanner.port.js';

/** A hard cut every `shotMs`, one middle keyframe per shot; no files. Deterministic. */
export function createFakeShotScanner(
  options: { shotMs?: number; workDir?: string } = {},
): ShotScanner {
  const shotMs = options.shotMs ?? 20_000;
  return {
    scan: ({ analysisId, durationMs, signal }) => {
      if (signal?.aborted === true) {
        return Promise.resolve(err(engineError('ABORTED', 'Shot scan was cancelled.')));
      }
      const shots: SceneShot[] = [];
      for (let start = 0, index = 0; start < durationMs; start += shotMs, index++) {
        const endMs = Math.min(durationMs, start + shotMs);
        const atMs = Math.round((start + endMs) / 2);
        const path = `${options.workDir ?? '/work'}/${analysisId}/keyframes/still-${String(atMs)}.jpg`;
        shots.push({ index, startMs: start, endMs, keyframes: [{ atMs, path }] });
      }
      return Promise.resolve(ok(shots));
    },
  };
}
