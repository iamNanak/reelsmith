import type { Analysis, EngineError, Result } from '@reelsmith/schema';
import type { CutNotes } from '../domain/cut-notes.js';

type PersonMaskStatus = 'none' | 'ready' | 'unavailable';

export interface MaskRequest {
  readonly input: string;
  /** The mask is written to `<outDir>/person-mask.mkv`. */
  readonly outDir: string;
  /** Probed facts: display size, rotation, frame grid and duration. */
  readonly media: Analysis['media'];
  readonly signal?: AbortSignal;
}

/**
 * Writes the person mask video for a clip (Apple Vision helper). An error never fails the
 * analysis: analyze reports it as a warning and records 'unavailable' (except ABORTED).
 */
export interface Masker {
  mask(req: MaskRequest): Promise<Result<PersonMaskStatus, EngineError>>;
}

/** Keeps analyses so later tools can load them by id. */
export interface AnalysisStore {
  /** Returns the path the analysis was written to. */
  save(req: { analysis: Analysis; dir: string }): Promise<Result<string, EngineError>>;
  load(req: { id: string; dir: string }): Promise<Result<Analysis, EngineError>>;
  /** Saves why the cuts are what they are as `<dir>/cut-notes.json`. */
  saveNotes(req: { notes: CutNotes; dir: string }): Promise<Result<void, EngineError>>;
}

export interface Clock {
  now(): Date;
}
