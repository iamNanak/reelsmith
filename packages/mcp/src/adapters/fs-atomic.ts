import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createNodeWorkFs } from '@reelsmith/platform';

const workFs = createNodeWorkFs();

/**
 * platform's atomic write (temp file in the same folder, fsync, rename): another process
 * reading the file sees the old content or the new, never half. platform does not create the
 * folder, so this does that first.
 */
export async function writeFileAtomic(path: string, data: string | Uint8Array): Promise<void> {
  await workFs.ensureDir(dirname(path));
  await workFs.writeFileAtomic(path, data);
}

/** Parsed JSON, or undefined when the file is missing or not JSON. */
export async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

export function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String(error.code);
  }
  return undefined;
}
