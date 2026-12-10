import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { BrollCandidate, BrollFile, BrollThumbnail } from '../../ports/broll-library.port.js';
import { pictureType } from './http-body.js';

export interface FolderSourceOptions {
  /** The user's own B-roll folder; it may not exist. */
  readonly dir: string;
  readonly maxFiles?: number;
}

export interface FolderSource {
  search(query: string, limit: number): Promise<BrollCandidate[]>;
  fetch(relativePath: string): Promise<Result<BrollFile, EngineError>>;
  thumbnail(relativePath: string): Promise<BrollThumbnail | undefined>;
}

const PICTURE = /\.(?:jpe?g|png|webp)$/iu;
const VIDEO = /\.(?:mp4|mov|m4v)$/iu;
const isMedia = (name: string): boolean => PICTURE.test(name) || VIDEO.test(name);
const MAX_DEPTH = 3;
const MAX_THUMB_BYTES = 300_000;
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

/** "Great-Wall_at dawn2.jpg" → ["great", "wall", "dawn"], plurals made singular. */
export function wordsOf(text: string): string[] {
  return text
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((word) => word.length >= 2)
    .map((word) =>
      word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word,
    );
}

async function pictures(dir: string, depth: number, budget: { left: number }): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const found: string[] = [];
  for (const entry of entries) {
    if (budget.left <= 0 || entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory() && depth < MAX_DEPTH)
      found.push(...(await pictures(path, depth + 1, budget)));
    else if (entry.isFile() && isMedia(entry.name)) {
      budget.left -= 1;
      found.push(path);
    }
  }
  return found;
}

/** Words from the file's path and its optional notes file (`photo.jpg.txt` or `photo.txt`). */
async function describe(root: string, path: string): Promise<Set<string>> {
  const bare = path.slice(0, -extname(path).length);
  const notes = await Promise.all(
    [`${path}.txt`, `${bare}.txt`].map((file) => readFile(file, 'utf8').catch(() => '')),
  );
  return new Set(wordsOf([relative(root, bare), ...notes].join(' ')));
}

function candidate(root: string, path: string): BrollCandidate {
  const rel = relative(root, path).split(sep).join('/');
  return {
    id: `folder:${rel}`,
    source: 'folder',
    title: basename(path),
    licence: 'your own',
    path,
    ...(VIDEO.test(path) ? { video: true } : {}),
  };
}

async function searchFolder(
  root: string,
  query: string,
  limits: { limit: number; maxFiles: number },
) {
  const wanted = new Set(wordsOf(query));
  if (wanted.size === 0) return [];
  const files = await pictures(root, 0, { left: limits.maxFiles });
  const scored = await Promise.all(
    files.map(async (path) => {
      const words = await describe(root, path);
      return { path, score: [...wanted].filter((word) => words.has(word)).length };
    }),
  );
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, limits.limit)
    .map((s) => candidate(root, s.path));
}

/** The file's absolute path when `rel` names a picture or clip inside the folder. */
async function fileInside(root: string, rel: string) {
  const path = resolve(root, rel);
  if (!path.startsWith(`${root}${sep}`) || !isMedia(path)) return undefined;
  const info = await stat(path).catch(() => undefined);
  return info?.isFile() === true ? { path, size: info.size } : undefined;
}

/** The user's own pictures and clips, matched to a search by the words in their names and notes. */
export function createFolderSource(options: FolderSourceOptions): FolderSource {
  const root = resolve(options.dir);
  const maxFiles = options.maxFiles ?? 2000;
  return {
    search: (query, limit) => searchFolder(root, query, { limit, maxFiles }),
    async fetch(rel) {
      const file = await fileInside(root, rel);
      if (file === undefined) {
        const message = `No picture or clip "${rel}" in your B-roll folder ${root}.`;
        return err(engineError('BROLL_UNKNOWN', message, 'Use an id find_broll returned.'));
      }
      return ok({ candidate: candidate(root, file.path), path: file.path, downloadedBytes: 0 });
    },
    async thumbnail(rel) {
      const file = await fileInside(root, rel);
      // Clips have no preview here: find_broll lists their length and shape instead.
      if (file === undefined || file.size > MAX_THUMB_BYTES || VIDEO.test(file.path)) {
        return undefined;
      }
      const data = new Uint8Array(await readFile(file.path));
      const type = pictureType(data);
      return type === undefined ? undefined : { data, mimeType: MIME[type] };
    },
  };
}
