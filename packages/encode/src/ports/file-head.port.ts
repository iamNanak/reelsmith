import type { EngineError, Result } from '@reelsmith/schema';

/** One file in a folder listing. */
export interface ListedFile {
  readonly name: string;
  readonly sizeBytes: number;
  readonly mtimeMs: number;
}

/** The few file reads probing a B-roll file needs. */
export interface FileHead {
  /** Sets the file's modified time to now; errors are ignored. */
  touch(path: string): Promise<void>;
  /** Up to `bytes` bytes from the start of the file. */
  readHead(path: string, bytes: number): Promise<Result<Uint8Array, EngineError>>;
  exists(path: string): Promise<boolean>;
  /** Moves a file to its final name (replacing any file there). */
  rename(from: string, to: string): Promise<Result<true, EngineError>>;
  /** Deletes a file; a missing file is fine. */
  remove(path: string): Promise<void>;
  /** The plain files directly inside a folder, with size and modified time. */
  list(dir: string): Promise<Result<ListedFile[], EngineError>>;
  /** Creates the folder (and parents) when missing. */
  makeDir(path: string): Promise<Result<true, EngineError>>;
}
