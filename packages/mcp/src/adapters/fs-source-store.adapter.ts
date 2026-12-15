import { access, mkdir, readdir, rm, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { SourceSidecar, SourceStore } from '../ports/source-store.port.js';
import { readJson, writeFileAtomic } from './fs-atomic.js';
import { moveNoClobber, nodeMoveOps, type MoveOps } from './fs-move-file.js';

export interface FsSourceStoreOptions {
  /** Replaces single file operations, so tests can act like Windows or a second disk. */
  readonly fs?: Partial<MoveOps>;
  /** Wait between rename retries; default 100 ms. */
  readonly retryDelayMs?: number;
}

type Move = (from: string, to: string) => Promise<boolean>;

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
  where: { sourcesDir: string; move: Move },
  req: Parameters<SourceStore['commit']>[0],
): Promise<Result<string, EngineError>> {
  const { sourcesDir } = where;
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
  return (await where.move(req.tempFile, path)) ? ok(path) : err(nameTaken());
}

/** Windows may hold a file a moment after its process ended, so rm retries. */
const removeDir = (dir: string): Promise<void> =>
  rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

/** Best effort: temp folders of downloads nobody resumed for `maxAgeMs`. */
async function removeStale(tempRoot: string, maxAgeMs: number): Promise<void> {
  const names = await readdir(tempRoot).catch((): string[] => []);
  const now = Date.now();
  for (const name of names) {
    const dir = join(tempRoot, name);
    try {
      if (now - (await stat(dir)).mtimeMs > maxAgeMs) await removeDir(dir);
    } catch {
      // Still in use or already gone: try again at the next download.
    }
  }
}

async function findSaved(path: string, videoId: string) {
  if (!(await exists(path))) return undefined;
  const sidecar = (await readJson(`${path}.json`)) as SourceSidecar | undefined;
  return sidecar?.videoId === videoId ? { path, sidecar } : undefined;
}

/** `<home>/sources/youtube/<name>.mp4` with `<name>.mp4.json` beside it. */
export function createFsSourceStore(
  homeDir: string,
  options: FsSourceStoreOptions = {},
): SourceStore {
  const sourcesDir = join(homeDir, 'sources', 'youtube');
  const tempRoot = join(homeDir, '.work', 'downloads');
  const tempOf = (key: string): string => join(tempRoot, safeKey(key));
  const ops: MoveOps = { ...nodeMoveOps, ...options.fs };
  const retryDelayMs = options.retryDelayMs ?? 100;
  const move: Move = (from, to) => moveNoClobber(from, to, { ops, retryDelayMs });
  return {
    homeDir,
    find: (fileName, videoId) => findSaved(join(sourcesDir, fileName), videoId),
    tempDir: async (key) => {
      await mkdir(tempOf(key), { recursive: true });
      // A resumed folder counts as fresh, so the stale sweep never removes it mid-download.
      const now = new Date();
      await utimes(tempOf(key), now, now);
      return tempOf(key);
    },
    commit: async (req) => {
      try {
        return await commitFile({ sourcesDir, move }, req);
      } catch (error) {
        return err(writeFailed(error));
      }
    },
    removeTemp: (key) => removeDir(tempOf(key)),
    removeStaleTemps: (maxAgeMs) => removeStale(tempRoot, maxAgeMs),
  };
}
