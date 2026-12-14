import { access, constants, copyFile, rename, unlink } from 'node:fs/promises';

/** The file operations a move uses; tests replace them to act like Windows or a second disk. */
export interface MoveOps {
  rename(from: string, to: string): Promise<void>;
  copyFile(from: string, to: string, mode: number): Promise<void>;
  unlink(path: string): Promise<void>;
}

export const nodeMoveOps: MoveOps = { rename, copyFile, unlink };

/** Windows refuses a rename for a moment while an antivirus or indexer holds the file. */
const BRIEFLY_LOCKED = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RETRIES = 5;

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

const codeOf = (error: unknown): string | undefined =>
  error instanceof Error && 'code' in error ? String(error.code) : undefined;

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Another disk: copy without overwriting, then delete the source; a half copy is removed. */
async function copyAcross(ops: MoveOps, from: string, to: string): Promise<boolean> {
  try {
    await ops.copyFile(from, to, constants.COPYFILE_EXCL);
  } catch (error) {
    if (codeOf(error) === 'EEXIST') return false;
    await ops.unlink(to).catch(() => undefined);
    throw error;
  }
  await ops.unlink(from);
  return true;
}

/**
 * Moves `from` to `to` but never over an existing file: false when `to` exists (checked right
 * before each try). Retries a briefly locked file, and copies across disks (EXDEV).
 */
export async function moveNoClobber(
  from: string,
  to: string,
  opts: { ops: MoveOps; retryDelayMs: number },
): Promise<boolean> {
  for (let attempt = 0; ; attempt += 1) {
    if (await exists(to)) return false;
    try {
      await opts.ops.rename(from, to);
      return true;
    } catch (error) {
      const code = codeOf(error);
      if (code === 'EXDEV') return copyAcross(opts.ops, from, to);
      if (code === undefined || !BRIEFLY_LOCKED.has(code) || attempt >= RETRIES) throw error;
      await pause(opts.retryDelayMs);
    }
  }
}
