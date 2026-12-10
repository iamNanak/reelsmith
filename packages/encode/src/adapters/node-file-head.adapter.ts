import { access, mkdir, open, rename, rm } from 'node:fs/promises';
import { engineError, err, ok } from '@reelsmith/schema';
import type { FileHead } from '../ports/file-head.port.js';

const failed = (path: string, cause: unknown) =>
  engineError(
    'INPUT_UNREADABLE',
    `Could not read ${path}: ${cause instanceof Error ? cause.message : String(cause)}`,
    'Check that the file exists and can be opened.',
  );

export function createNodeFileHead(): FileHead {
  return {
    async readHead(path, bytes) {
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
    },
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
    remove: (path) => rm(path, { force: true }),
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
