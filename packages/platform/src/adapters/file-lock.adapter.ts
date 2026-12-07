import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat, utimes } from 'node:fs/promises';
import { hostname } from 'node:os';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * A cross-process lock file (`open(…, 'wx')`), so two Reelsmith servers (or a server and the
 * fetch script) never download the same asset into the same `.part` file. The holder touches
 * the file while it works; a lock whose owner died, or that nobody touched for `staleMs`, is
 * taken over.
 */
export interface FileLockOptions {
  readonly signal?: AbortSignal | undefined;
  readonly staleMs?: number;
  readonly pollMs?: number;
}

interface Owner {
  readonly pid: number;
  readonly host: string;
}

const STALE_MS = 120_000;
const POLL_MS = 100;

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function isStale(path: string, staleMs: number): Promise<boolean> {
  const info = await stat(path).catch(() => undefined);
  if (info === undefined) return false;
  if (Date.now() - info.mtimeMs > staleMs) return true;
  const text = await readFile(path, 'utf8').catch(() => '');
  try {
    const owner = JSON.parse(text) as Owner;
    return owner.host === hostname() && !alive(owner.pid);
  } catch {
    return false;
  }
}

/** Moves a stale lock aside first, so only one waiter ever takes it over. */
async function breakStale(path: string): Promise<void> {
  const aside = `${path}.${randomUUID()}.stale`;
  await rename(path, aside).catch(() => undefined);
  await rm(aside, { force: true });
}

async function tryCreate(path: string): Promise<boolean> {
  try {
    const handle = await open(path, 'wx');
    await handle.writeFile(JSON.stringify({ pid: process.pid, host: hostname() }));
    await handle.close();
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
}

/** Waits for the lock; false when the signal aborted first. */
async function acquire(path: string, options: FileLockOptions): Promise<boolean> {
  await mkdir(dirname(path), { recursive: true });
  const staleMs = options.staleMs ?? STALE_MS;
  while (options.signal?.aborted !== true) {
    if (await tryCreate(path)) return true;
    if (await isStale(path, staleMs)) await breakStale(path);
    else await sleep(options.pollMs ?? POLL_MS);
  }
  return false;
}

/** Runs `work` while holding the lock; undefined when aborted before the lock was free. */
export async function withFileLock<T>(
  path: string,
  work: () => Promise<T>,
  options: FileLockOptions = {},
): Promise<{ readonly value: T } | undefined> {
  if (!(await acquire(path, options))) return undefined;
  const touchMs = Math.max(1000, (options.staleMs ?? STALE_MS) / 4);
  const timer = setInterval(() => {
    const now = new Date();
    utimes(path, now, now).catch(() => undefined);
  }, touchMs);
  try {
    return { value: await work() };
  } finally {
    clearInterval(timer);
    await rm(path, { force: true });
  }
}
