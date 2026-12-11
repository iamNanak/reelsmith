import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DraftFile } from '../domain/draft-prune.js';
import type { DraftStore } from '../ports/draft-store.port.js';

const metaName = (name: string): string => `${name}.json`;

async function fileOf(dir: string, name: string): Promise<DraftFile | undefined> {
  try {
    const facts = await stat(join(dir, name));
    return facts.isFile() ? { name, sizeBytes: facts.size, mtimeMs: facts.mtimeMs } : undefined;
  } catch {
    return undefined; // Removed while listing.
  }
}

async function listDir(dir: string): Promise<DraftFile[]> {
  const names = await readdir(dir).catch(() => []);
  const files = await Promise.all(names.map((name) => fileOf(dir, name)));
  return files.filter((file): file is DraftFile => file !== undefined);
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

async function touchFile(path: string): Promise<void> {
  const now = new Date();
  await utimes(path, now, now).catch(() => undefined);
}

/** The draft cache on disk; the folder is made by `ready` or the first meta write. */
export function createFsDraftStore(dir: string): DraftStore {
  return {
    ready: async () => {
      await mkdir(dir, { recursive: true });
    },
    pathOf: (name) => join(dir, name),
    exists: async (name) => (await fileOf(dir, name)) !== undefined,
    list: () => listDir(dir),
    readMeta: (name) => readJson(join(dir, metaName(name))),
    writeMeta: async (name, meta) => {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, metaName(name)), JSON.stringify(meta));
    },
    touch: async (name) => {
      await touchFile(join(dir, name));
      await touchFile(join(dir, metaName(name)));
    },
    rename: (from, to) => rename(join(dir, from), join(dir, to)),
    remove: (name) => rm(join(dir, name), { force: true }),
  };
}
