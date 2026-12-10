// The studio's own saved files, beside the MCP server's work: `<home>/.studio/` holds named
// versions per clip, the brand kit, joined clips and their sidecars, uploads and references.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface StudioStore {
  readonly dir: string;
  /** undefined when nothing is saved there yet. */
  read(rel: string): Promise<unknown>;
  write(rel: string, value: unknown): Promise<void>;
  /** An absolute path under the studio folder, its parent folder made. */
  path(rel: string): Promise<string>;
}

export function createStudioStore(home: string): StudioStore {
  const dir = join(home, '.studio');
  const at = (rel: string) => join(dir, rel);
  return {
    dir,
    read: async (rel) => {
      try {
        return JSON.parse(await readFile(at(rel), 'utf8')) as unknown;
      } catch {
        return undefined;
      }
    },
    write: async (rel, value) => {
      const file = at(rel);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.part`, JSON.stringify(value, null, 2));
      await rename(`${file}.part`, file);
    },
    path: async (rel) => {
      await mkdir(dirname(at(rel)), { recursive: true });
      return at(rel);
    },
  };
}

/** File-name-safe text: letters, digits, dot, dash and underscore. */
export function safeName(name: string, fallback = 'file'): string {
  const cleaned = name
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|-+$/g, '')
    .slice(0, 80);
  return cleaned === '' ? fallback : cleaned;
}
