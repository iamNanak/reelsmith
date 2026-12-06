import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { binaryCandidates } from '../domain/binary-candidates.js';

async function isExecutableFile(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/**
 * Finds a program on PATH, then in /opt/homebrew/bin and /usr/local/bin. Returns the full path
 * of the first executable regular file, or undefined when there is none.
 */
export async function findBinary(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  for (const candidate of binaryCandidates(name, env.PATH)) {
    if (await isExecutableFile(candidate)) return candidate;
  }
  return undefined;
}
