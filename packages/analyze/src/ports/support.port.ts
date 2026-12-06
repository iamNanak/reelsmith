import type { Analysis, EngineError, Result } from '@reelsmith/schema';

export type PersonMaskStatus = 'none' | 'ready' | 'unavailable';

/** Writes the person mask video for a clip (Apple Vision helper). */
export interface Masker {
  mask(req: {
    input: string;
    outDir: string;
    signal?: AbortSignal;
  }): Promise<Result<PersonMaskStatus, EngineError>>;
}

/** Keeps analyses so later tools can load them by id. */
export interface AnalysisStore {
  /** Returns the path the analysis was written to. */
  save(req: { analysis: Analysis; dir: string }): Promise<Result<string, EngineError>>;
  load(req: { id: string; dir: string }): Promise<Result<Analysis, EngineError>>;
}

export interface Clock {
  now(): Date;
}
