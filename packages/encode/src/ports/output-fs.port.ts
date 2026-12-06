/**
 * The file operations encode needs around an output. Platform's WorkFs (0003) has
 * remove/freeBytes but no rename yet; see the contract-change note in the encode report.
 */
export interface OutputFs {
  /** Atomic move within one volume: `.part` → final name. */
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  freeBytes(dir: string): Promise<number>;
}
