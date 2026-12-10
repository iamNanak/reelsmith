import { ok, type EngineError, type Result } from '@reelsmith/schema';
import { LOUDNESS_STEP_MS, LOUDNESS_VERSION, type LoudnessFile } from '../domain/loudness.js';
import type { LoudnessDecoder, LoudnessStore } from '../ports/loudness.port.js';

export interface LoudnessScanRequest {
  readonly input: string;
  /** The analysis folder (`<workDir>/<analysisId>`). */
  readonly dir: string;
  readonly durationMs: number;
  readonly signal?: AbortSignal;
}

export interface LoudnessScanner {
  /** Cached in `<dir>/loudness.json`; a second call for the same folder reads it back. */
  scan(req: LoudnessScanRequest): Promise<Result<LoudnessFile, EngineError>>;
}

/**
 * The source's loudness per 50 ms, for the clip finder's Energy grade. Reads the analysis's
 * own audio.wav when it kept one (already decoded), else decodes the source once.
 */
export function createLoudnessScanner(deps: {
  decoder: LoudnessDecoder;
  store: LoudnessStore;
}): LoudnessScanner {
  return {
    async scan(req) {
      const cached = await deps.store.load(req.dir);
      if (cached?.durationMs === req.durationMs) return ok(cached);
      const input = (await deps.store.analysisAudio(req.dir)) ?? req.input;
      const db = await deps.decoder.decode({
        input,
        ...(req.signal === undefined ? {} : { signal: req.signal }),
      });
      if (!db.ok) return db;
      const file: LoudnessFile = {
        version: LOUDNESS_VERSION,
        durationMs: req.durationMs,
        stepMs: LOUDNESS_STEP_MS,
        db: db.value,
      };
      await deps.store.save(req.dir, file);
      return ok(file);
    },
  };
}
