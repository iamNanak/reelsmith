import type { DraftFile } from '../../domain/draft-prune.js';
import type { DraftStore, StoredMeta } from '../../ports/draft-store.port.js';

interface Entry {
  sizeBytes: number;
  mtimeMs: number;
  meta?: StoredMeta;
}

function moveEntry(files: Map<string, Entry>, from: string, to: string): Promise<void> {
  const entry = files.get(from);
  if (entry === undefined) return Promise.reject(new Error(`no draft file ${from}`));
  files.delete(from);
  files.set(to, entry);
  return Promise.resolve();
}

/**
 * The draft cache in memory, for tests. Every write or touch is strictly later than the one
 * before (the wall clock, nudged forward), so least-recently-used order is exact. `write` stands in for a
 * renderer writing a draft file.
 */
export function createMemoryDraftStore(
  dir = '/drafts',
): DraftStore & { write(name: string, bytes: number): void } {
  const files = new Map<string, Entry>();
  let last = 0;
  const later = (): number => (last = Math.max(Date.now(), last + 1));
  return {
    ready: () => Promise.resolve(),
    pathOf: (name) => `${dir}/${name}`,
    exists: (name) => Promise.resolve(files.has(name)),
    list: () =>
      Promise.resolve(
        [...files].map(([name, e]): DraftFile => ({
          name,
          sizeBytes: e.sizeBytes,
          mtimeMs: e.mtimeMs,
        })),
      ),
    readMeta: (name) => Promise.resolve(files.get(`${name}.json`)?.meta),
    writeMeta: (name, meta) => {
      files.set(`${name}.json`, { sizeBytes: JSON.stringify(meta).length, mtimeMs: later(), meta });
      return Promise.resolve();
    },
    touch: (name) => {
      for (const key of [name, `${name}.json`]) {
        const entry = files.get(key);
        if (entry !== undefined) entry.mtimeMs = later();
      }
      return Promise.resolve();
    },
    rename: (from, to) => moveEntry(files, from, to),
    remove: (name) => {
      files.delete(name);
      return Promise.resolve();
    },
    write: (name, bytes) => {
      files.set(name, { sizeBytes: bytes, mtimeMs: later() });
    },
  };
}
