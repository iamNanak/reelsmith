import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { binaryCandidates, type PathStyle } from '../domain/binary-candidates.js';

async function isExecutableFile(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** Windows env keys are case-insensitive (`Path`), but a copied env object keeps one spelling. */
function pathVariable(env: NodeJS.ProcessEnv, style: PathStyle): string | undefined {
  if (style === 'posix') return env.PATH;
  const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH');
  return key === undefined ? undefined : env[key];
}

/**
 * Finds a program on PATH, then (macOS and Linux) in /opt/homebrew/bin and /usr/local/bin; on
 * Windows a bare name means `<name>.exe`. Returns the full path of the first executable regular
 * file, or undefined when there is none.
 */
export async function findBinary(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  style: PathStyle = process.platform === 'win32' ? 'win32' : 'posix',
): Promise<string | undefined> {
  for (const candidate of binaryCandidates(name, pathVariable(env, style), style)) {
    if (await isExecutableFile(candidate)) return candidate;
  }
  return undefined;
}
