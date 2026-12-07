import type { Analysis, EngineError, Result } from '@reelsmith/schema';

/** Progress callback shared by every long call (docs/decisions/0003-package-apis.md). */
export type ProgressFn = (p: { stage: string; percent: number; note?: string }) => void;

/** Shaped after `analyzeClip` in @reelsmith/analyze (0003). */
export interface AnalyzeRequest {
  /** Absolute, real path, already resolved and checked readable by mcp. */
  readonly path: string;
  /** `<REELSMITH_HOME>/.work`; the analyzer creates `<analysisId>/` inside. */
  readonly workDir: string;
  readonly language?: string;
  readonly onProgress?: ProgressFn;
  /** Problems that did not stop the analysis (no person mask, no face track, …). */
  readonly onWarning?: (warning: EngineError) => void;
  readonly signal?: AbortSignal;
}

export interface ClipAnalyzer {
  analyze(req: AnalyzeRequest): Promise<Result<Analysis, EngineError>>;
}
