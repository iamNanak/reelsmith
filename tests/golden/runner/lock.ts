// expected/expected.lock.json: the sha256 of every approved file, the git commit and the date, so
// a synced or hand-copied expected set can be checked byte for byte.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { z } from 'zod';

export const LOCK_FILE = 'expected.lock.json';

export const LockSchema = z.strictObject({
  version: z.literal(1),
  gitCommit: z.string().min(1),
  createdAt: z.iso.datetime(),
  /** Path relative to expected/, e.g. "talking-head-01.billboard/reel.mp4" → sha256. */
  files: z.record(z.string().min(1), z.string().regex(/^[a-f0-9]{64}$/)),
});

export type Lock = z.infer<typeof LockSchema>;

export function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => {
        resolve(hash.digest('hex'));
      });
  });
}

/** Lock files, .gitkeep and dot folders (staging, old copies) are not part of the set. */
function counts(name: string): boolean {
  return !name.startsWith('.') && name !== LOCK_FILE;
}

/** A lock key always uses '/', so a lock written on Windows matches one written on a Mac. */
export function lockKey(relativePath: string, separator: string = sep): string {
  return relativePath.split(separator).join('/');
}

export async function hashTree(dir: string): Promise<Record<string, string>> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => lockKey(relative(dir, join(entry.parentPath, entry.name))))
    .filter((path) => path.split('/').every(counts))
    .sort();
  const hashes: Record<string, string> = {};
  for (const path of files) hashes[path] = await sha256File(join(dir, path));
  return hashes;
}

/** One message per file that is missing or differs from the lock. */
export function verifyHashes(
  locked: Readonly<Record<string, string>>,
  actual: Readonly<Record<string, string>>,
): string[] {
  return Object.entries(locked).flatMap(([path, sha]) => {
    if (actual[path] === undefined) return [`${path}: missing (listed in ${LOCK_FILE})`];
    return actual[path] === sha ? [] : [`${path}: sha256 does not match ${LOCK_FILE}`];
  });
}

export async function readLock(dir: string): Promise<Lock | undefined> {
  try {
    return LockSchema.parse(JSON.parse(await readFile(join(dir, LOCK_FILE), 'utf8')));
  } catch {
    return undefined;
  }
}

/** Written to a temporary name first, then renamed, so a reader never sees half a lock. */
export async function writeLock(dir: string, lock: Lock): Promise<void> {
  const temp = join(dir, `.${LOCK_FILE}.tmp`);
  await writeFile(temp, `${JSON.stringify(lock, null, 2)}\n`);
  await rename(temp, join(dir, LOCK_FILE));
}
