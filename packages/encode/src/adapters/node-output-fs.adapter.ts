import { rename, rm, statfs } from 'node:fs/promises';
import type { OutputFs } from '../ports/output-fs.port.js';

/**
 * TEMPORARY: node OutputFs for integration tests until @reelsmith/platform's WorkFs gains
 * `rename`. The lead swaps in platform's adapter in the mcp container and deletes this.
 */
export function createNodeOutputFs(): OutputFs {
  return {
    rename: (from, to) => rename(from, to),
    remove: (path) => rm(path, { force: true }),
    async freeBytes(dir) {
      const stats = await statfs(dir);
      return stats.bavail * stats.bsize;
    },
  };
}
