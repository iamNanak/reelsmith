import { access, mkdir, rename, rm, stat } from 'node:fs/promises';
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

function writeFailed(error: unknown): EngineError {
  return engineError(
    'DOWNLOAD_FAILED',
    `Could not save the video: ${error instanceof Error ? error.message : String(error)}`,
    'Check that the sources folder is writable and has free space, then try again.',
  );
}

const sizeOf = (path: string): Promise<number> => stat(path).then((s) => s.size);

/**
 * Sidecar first (atomic), then the rename: a crash between them leaves only a sidecar, which
 * `find` ignores. A video already there without a sidecar, of the same size, is our own earlier
 * save that crashed; it gets its sidecar. Any other file with that name is never replaced.
 */
async function commitFile(
  sourcesDir: string,
  req: Parameters<SourceStore['commit']>[0],
): Promise<Result<string, EngineError>> {
  const path = join(sourcesDir, req.fileName);
  await mkdir(sourcesDir, { recursive: true });
  const json = JSON.stringify(req.sidecar, null, 2);
  if (await exists(path)) {
    const ours =
      !(await exists(`${path}.json`)) && (await sizeOf(path)) === (await sizeOf(req.tempFile));
    if (!ours) return err(nameTaken());
    await writeFileAtomic(`${path}.json`, json);
    return ok(path);
  }
  await writeFileAtomic(`${path}.json`, json);
  await rename(req.tempFile, path);
  return ok(path);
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
    commit: async (req) => {
      try {
        return await commitFile(sourcesDir, req);
      } catch (error) {
        return err(writeFailed(error));
      }
    },
    removeTemp: (key) => rm(tempOf(key), { recursive: true, force: true }),
  };
}
