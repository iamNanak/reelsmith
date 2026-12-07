import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import type { MusicFiles } from '../ports/music-store.port.js';

/** MusicFiles on node:fs. Downloads go through the shared asset store (@reelsmith/platform). */
export function createNodeMusicFiles(): MusicFiles {
  return {
    makeDir: async (dir) => {
      await mkdir(dir, { recursive: true });
    },
    rename: (from, to) => rename(from, to),
    remove: (path) => rm(path, { force: true }),
    writeText: (path, text) => writeFile(path, text, 'utf8'),
  };
}
