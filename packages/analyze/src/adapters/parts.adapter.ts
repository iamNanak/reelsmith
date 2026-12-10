import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { PartStore } from '../ports/parts.port.js';

/** Part files on disk. */
export function createFsPartStore(): PartStore {
  return {
    async read(path) {
      try {
        return JSON.parse(await readFile(path, 'utf8')) as unknown;
      } catch {
        return undefined;
      }
    },
    async write(path, value) {
      await mkdir(dirname(path), { recursive: true });
      const temp = `${path}.${String(process.pid)}.tmp`;
      await writeFile(temp, JSON.stringify(value));
      await rename(temp, path);
    },
    async remove(path) {
      await rm(path, { force: true });
    },
  };
}

/** Part files in memory, for tests and the mcp fake container. */
export function createMemoryPartStore(): PartStore & { readonly files: Map<string, unknown> } {
  const files = new Map<string, unknown>();
  return {
    files,
    read: (path) => Promise.resolve(structuredClone(files.get(path))),
    write: (path, value) => {
      files.set(path, structuredClone(value));
      return Promise.resolve();
    },
    remove: (path) => {
      files.delete(path);
      return Promise.resolve();
    },
  };
}
