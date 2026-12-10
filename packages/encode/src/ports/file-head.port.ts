import type { EngineError, Result } from '@reelsmith/schema';

/** The few file reads probing a B-roll file needs. */
export interface FileHead {
  /** Up to `bytes` bytes from the start of the file. */
  readHead(path: string, bytes: number): Promise<Result<Uint8Array, EngineError>>;
  exists(path: string): Promise<boolean>;
  /** Moves a file to its final name (replacing any file there). */
  rename(from: string, to: string): Promise<Result<true, EngineError>>;
  /** Deletes a file; a missing file is fine. */
  remove(path: string): Promise<void>;
  /** Creates the folder (and parents) when missing. */
  makeDir(path: string): Promise<Result<true, EngineError>>;
}
