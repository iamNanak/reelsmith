/**
 * Small JSON files in an analysis folder (one per chunk of a long source), so a long run that
 * stops part way resumes from the last finished chunk instead of the start.
 */
export interface PartStore {
  /** Undefined when the file is missing or not JSON. */
  read(path: string): Promise<unknown>;
  /** Written atomically (temp file, then rename). */
  write(path: string, value: unknown): Promise<void>;
  /** Gone afterwards; no error when it was never there. */
  remove(path: string): Promise<void>;
}
