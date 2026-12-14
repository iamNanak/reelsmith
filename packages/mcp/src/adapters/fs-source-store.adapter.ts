import { access, mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { SourceSidecar, SourceStore } from '../ports/source-store.port.js';
import { readJson, writeFileAtomic } from './fs-atomic.js';

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

const safeKey = (key: string): string => key.replace(/[^A-Za-z0-9_.-]+/g, '_');

function nameTaken(): EngineError {
  return engineError(
    'DOWNLOAD_FAILED',
    'A file with that name already exists in sources.',
    'Remove or rename it in the sources folder, then try again.',
  );
}

/** `<home>/sources/youtube/<name>.mp4` with `<name>.mp4.json` beside it. */
export function createFsSourceStore(homeDir: string): SourceStore {
  const sourcesDir = join(homeDir, 'sources', 'youtube');
  const tempRoot = join(homeDir, '.work', 'downloads');
  const tempOf = (key: string): string => join(tempRoot, safeKey(key));
  return {
    homeDir,
    find: async (fileName) => {
      const path = join(sourcesDir, fileName);
      if (!(await exists(path))) return undefined;
      const sidecar = await readJson(`${path}.json`);
      return sidecar === undefined ? undefined : { path, sidecar: sidecar as SourceSidecar };
    },
    tempDir: async (key) => {
      await mkdir(tempOf(key), { recursive: true });
      return tempOf(key);
    },
    commit: async ({ tempFile, fileName, sidecar }): Promise<Result<string, EngineError>> => {
      const path = join(sourcesDir, fileName);
      await mkdir(sourcesDir, { recursive: true });
      if (await exists(path)) return err(nameTaken());
      await rename(tempFile, path);
      await writeFileAtomic(`${path}.json`, JSON.stringify(sidecar, null, 2));
      return ok(path);
    },
    removeTemp: (key) => rm(tempOf(key), { recursive: true, force: true }),
  };
}
