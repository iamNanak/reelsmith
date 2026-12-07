import { rename } from 'node:fs/promises';
import { createNodeWorkFs, type WorkFs } from '@reelsmith/platform';
import type { OutputFs } from '../ports/output-fs.port.js';

/**
 * encode's OutputFs on platform's WorkFs. WorkFs has `remove` and `freeBytes` but no
 * `rename`, so the `.part` → final move is the one call made here directly (same directory,
 * so it stays atomic). Drop it once WorkFs gains `rename` (contract request in the W3 report).
 */
export function createNodeOutputFs(work: WorkFs = createNodeWorkFs()): OutputFs {
  return {
    rename: (from, to) => rename(from, to),
    remove: (path) => work.remove(path),
    freeBytes: (dir) => work.freeBytes(dir),
  };
}
