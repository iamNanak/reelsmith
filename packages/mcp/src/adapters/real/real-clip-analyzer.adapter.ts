import type { Analysis, EngineError, Result } from '@reelsmith/schema';
import type { ClipAnalyzer, ProgressFn } from '../../ports/clip-analyzer.port.js';
import type { Logger } from '../../ports/logger.port.js';

/** The slice of @reelsmith/analyze's `Analyzer` this adapter uses. */
export interface AnalyzeEngine {
  analyzeClip(req: {
    readonly path: string;
    readonly workDir: string;
    readonly language?: string;
    readonly onProgress?: ProgressFn;
    readonly onWarning?: (warning: EngineError) => void;
    readonly signal?: AbortSignal;
  }): Promise<Result<Analysis, EngineError>>;
}

/** Where the ONNX models (person masks off macOS, face track) are expected. */
export interface OnnxModelFacts {
  /** Catalog ids of the ONNX models, as analyze names them in MODEL_MISSING messages. */
  readonly ids: readonly string[];
  /** The first folder the server looks in (REELSMITH_MODELS_DIR, else the default). */
  readonly dir: string;
}

/**
 * ClipAnalyzer on @reelsmith/analyze. The language is passed through as given (the use case
 * leaves it out for 'auto'). Warnings that did not stop the analysis (no person mask, no face
 * track) go to the log and to the caller, which shows them to the agent. A missing ONNX model
 * gets the repo's fetch command as its hint instead of a raw download line.
 */
export function createRealClipAnalyzer(deps: {
  readonly engine: AnalyzeEngine;
  readonly logger: Logger;
  readonly onnxModels?: OnnxModelFacts;
}): ClipAnalyzer {
  return {
    analyze: (req) =>
      deps.engine.analyzeClip({
        ...req,
        onWarning: (raw) => {
          const warning = withFetchHint(raw, deps.onnxModels);
          deps.logger.warn('analyze warning', { path: req.path, ...warning });
          req.onWarning?.(warning);
        },
      }),
  };
}

function withFetchHint(warning: EngineError, models: OnnxModelFacts | undefined): EngineError {
  const aboutOnnx =
    models !== undefined &&
    warning.code === 'MODEL_MISSING' &&
    (models.ids.some((id) => warning.message.includes(id)) || warning.message.includes('.onnx'));
  if (!aboutOnnx) {
    return warning;
  }
  return {
    ...warning,
    hint: `Fetch the face-track and person-mask models (about 1 MB, Apache-2.0) with: REELSMITH_MODELS_DIR="${models.dir}" pnpm --filter @reelsmith/analyze models:fetch — then call analyze again.`,
  };
}
