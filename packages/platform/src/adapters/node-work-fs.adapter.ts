import { randomUUID } from 'node:crypto';
import { access, mkdir, open, readdir, readFile, rename, rm, statfs } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { WorkFs } from '../ports/work-fs.port.js';

const NOT_FOUND_CODES = new Set(['ENOENT', 'ENOTDIR']);

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

async function writeFileAtomic(path: string, data: string | Uint8Array): Promise<void> {
  // Same directory as the target, so the rename never crosses volumes and stays atomic.
  const temp = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  try {
    const handle = await open(temp, 'w');
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

async function readText(path: string): Promise<Result<string, EngineError>> {
  try {
    return ok(await readFile(path, 'utf8'));
  } catch (error) {
    const code = errorCode(error);
    if (code !== undefined && NOT_FOUND_CODES.has(code)) {
      return err(engineError('FILE_NOT_FOUND', `No file at ${path}.`, 'Check the path.'));
    }
    const reason = code ?? 'unknown error';
    return err(engineError('FILE_NOT_READABLE', `Cannot read ${path} (${reason}).`));
  }
}

async function freeBytes(dir: string): Promise<number> {
  const stats = await statfs(dir);
  return stats.bavail * stats.bsize;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function list(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).sort();
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return [];
    throw error;
  }
}

/** WorkFs on node:fs. */
export function createNodeWorkFs(): WorkFs {
  return {
    writeFileAtomic,
    readText,
    freeBytes,
    exists,
    remove: (path) => rm(path, { recursive: true, force: true }),
    list,
    ensureDir: async (dir) => {
      await mkdir(dir, { recursive: true });
    },
  };
}
