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

/**
 * ClipAnalyzer on @reelsmith/analyze. The language is passed through as given (the use case
 * leaves it out for 'auto'). Warnings that did not stop the analysis (person masks could not
 * be made, for example) go to the log: a finished analysis has no other place to carry them,
 * and its `masks.person: 'unavailable'` already tells the agent.
 */
export function createRealClipAnalyzer(deps: {
  readonly engine: AnalyzeEngine;
  readonly logger: Logger;
}): ClipAnalyzer {
  return {
    analyze: (req) =>
      deps.engine.analyzeClip({
        ...req,
        onWarning: (warning) => {
          deps.logger.warn('analyze warning', { path: req.path, ...warning });
        },
      }),
  };
}
