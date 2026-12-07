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

/** The models analyze can ask for: catalog ids and file names, as MODEL_MISSING names them. */
export interface ModelFacts {
  readonly models: readonly { readonly id: string; readonly file: string }[];
}

/**
 * ClipAnalyzer on @reelsmith/analyze. The language is passed through as given (the use case
 * leaves it out for 'auto'). Warnings that did not stop the analysis (no person mask, no face
 * track) go to the log and to the caller, which shows them to the agent. A missing model (a
 * warning for the ONNX ones, an error for whisper) gets the exact install_assets call as its
 * hint, so the agent can fetch it after telling the user the size.
 */
export function createRealClipAnalyzer(deps: {
  readonly engine: AnalyzeEngine;
  readonly logger: Logger;
  readonly models?: ModelFacts;
}): ClipAnalyzer {
  return {
    analyze: async (req) => {
      const result = await deps.engine.analyzeClip({
        ...req,
        onWarning: (raw) => {
          const warning = withInstallHint(raw, deps.models);
          deps.logger.warn('analyze warning', { path: req.path, ...warning });
          req.onWarning?.(warning);
        },
      });
      return result.ok ? result : { ok: false, error: withInstallHint(result.error, deps.models) };
    },
  };
}

function withInstallHint(error: EngineError, models: ModelFacts | undefined): EngineError {
  if (models === undefined || error.code !== 'MODEL_MISSING') return error;
  const named = models.models.filter(
    (m) => names(error.message, m.id) || error.message.includes(m.file),
  );
  if (named.length === 0) return error;
  const ids = named.map((model) => `model:${model.id}`);
  return {
    ...error,
    hint: `Tell the user the download size, then call install_assets ${JSON.stringify({ ids })} and call analyze again.`,
  };
}

/** `whisper-base` names itself, not `whisper-base.en`. */
function names(message: string, id: string): boolean {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w.-])${escaped}(?![\\w.-])`).test(message);
}
