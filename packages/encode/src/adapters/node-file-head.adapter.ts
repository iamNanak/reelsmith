import { access, mkdir, open, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { FileHead, ListedFile } from '../ports/file-head.port.js';

const failed = (path: string, cause: unknown) =>
  engineError(
    'INPUT_UNREADABLE',
    `Could not read ${path}: ${cause instanceof Error ? cause.message : String(cause)}`,
    'Check that the file exists and can be opened.',
  );

async function readHead(path: string, bytes: number): Promise<Result<Uint8Array, EngineError>> {
  try {
    const handle = await open(path, 'r');
    try {
      const buffer = new Uint8Array(bytes);
      const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
      return ok(buffer.subarray(0, bytesRead));
    } finally {
      await handle.close();
    }
  } catch (cause) {
    return err(failed(path, cause));
  }
}

async function listFiles(dir: string): Promise<Result<ListedFile[], EngineError>> {
  try {
    const names = await readdir(dir);
    const files = await Promise.all(
      names.map(async (name) => {
        const info = await stat(`${dir}/${name}`).catch(() => undefined);
        return info?.isFile() === true
          ? { name, sizeBytes: info.size, mtimeMs: info.mtimeMs }
          : undefined;
      }),
    );
    return ok(files.filter((f) => f !== undefined));
  } catch (cause) {
    return err(failed(dir, cause));
  }
}

export function createNodeFileHead(): FileHead {
  return {
    readHead,
    exists: (path) =>
      access(path).then(
        () => true,
        () => false,
      ),
    async rename(from, to) {
      try {
        await rename(from, to);
        return ok(true);
      } catch (cause) {
        return err(failed(to, cause));
      }
    },
    touch: (path) => utimes(path, new Date(), new Date()).catch(() => undefined),
    remove: (path) => rm(path, { force: true }),
    list: listFiles,
    async makeDir(path) {
      try {
        await mkdir(path, { recursive: true });
        return ok(true);
      } catch (cause) {
        return err(failed(path, cause));
      }
    },
  };
}
