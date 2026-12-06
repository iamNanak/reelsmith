import type { EngineError, Result } from '@reelsmith/schema';

/** Finds a verified model file on disk. */
export interface ModelStore {
  /**
   * Absolute path of the model with this catalog id, after checking its size and sha256.
   * MODEL_MISSING (with a download command and size in the hint) when it is absent or damaged.
   */
  locate(id: string): Promise<Result<string, EngineError>>;
}
