import { ok, type Analysis, type EngineError, type Result } from '@reelsmith/schema';
import { personMaskPath } from '../domain/media-info.js';
import type { AnalyzeDeps } from './analyze-deps.js';
import { withSignal } from './speech-stage.js';
import { personMaskStage } from './visual-stage.js';

/** The parts of an AnalyzeRequest the cache check reads (kept local: no import cycle). */
interface CachedMaskRequest {
  readonly path: string;
  readonly workDir: string;
  readonly onProgress?: (p: { stage: string; percent: number; note?: string }) => void;
  readonly onWarning?: (warning: EngineError) => void;
  readonly signal?: AbortSignal;
}

export interface CachedMaskInput {
  readonly deps: AnalyzeDeps;
  readonly req: CachedMaskRequest;
  readonly cached: Analysis;
  /** `<workDir>/<analysisId>`: the mask is written here as person-mask.mkv. */
  readonly dir: string;
}

/**
 * A cached analysis that says masks.person 'ready' but whose person-mask.mkv was deleted:
 * run only the person-mask step again (the same one a fresh analysis runs) and save the
 * result. If the file is there (or the analysis never had a mask), it is returned untouched.
 */
export async function checkCachedMask(
  input: CachedMaskInput,
): Promise<Result<Analysis, EngineError>> {
  const { deps, req, cached, dir } = input;
  const maskPath = personMaskPath(cached, req.workDir);
  if (maskPath === undefined || (await deps.files.exists({ path: maskPath }))) {
    return ok(cached);
  }
  const person = await personMaskStage({
    deps,
    path: req.path,
    media: cached.media,
    dir,
    ...(req.onProgress ? { onProgress: req.onProgress } : {}),
    ...(req.onWarning ? { onWarning: req.onWarning } : {}),
    ...withSignal(req.signal),
  });
  if (!person.ok) {
    return person;
  }
  const analysis: Analysis = { ...cached, masks: { ...cached.masks, person: person.value } };
  const saved = await deps.store.save({ analysis, dir });
  return saved.ok ? ok(analysis) : saved;
}
