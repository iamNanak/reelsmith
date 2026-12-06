import { randomUUID } from 'node:crypto';
import { mkdir, open, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { EngineLock, LockHandle, ProcessInfo } from '../ports/job-store.port.js';
import { errorCode, readJson } from './fs-atomic.js';

/** Tokens of locks held right now by this process. */
const heldTokens = new Set<string>();

/** A lock file nobody managed to write a record into (crash mid-create) is stale after this. */
const UNREADABLE_STALE_MS = 5_000;

interface LockRecord {
  readonly pid: number;
  /** Tells two holders in the same process (two containers in a test) apart. */
  readonly token: string;
  readonly since: string;
}

/**
 * `<home>/.work/engine.lock`, created with O_EXCL so only one process can create it. The file
 * holds the owner's pid; when that process is gone the lock is stale and is taken over.
 */
export function createFileEngineLock(lockPath: string, processInfo: ProcessInfo): EngineLock {
  return {
    tryAcquire: async () => {
      const handle = await tryCreate(lockPath, processInfo.pid);
      if (handle !== undefined) {
        return handle;
      }
      if (!(await isStale(lockPath, processInfo))) {
        return undefined;
      }
      await rm(lockPath, { force: true });
      return tryCreate(lockPath, processInfo.pid);
    },
  };
}

async function tryCreate(lockPath: string, pid: number): Promise<LockHandle | undefined> {
  await mkdir(dirname(lockPath), { recursive: true });
  const record: LockRecord = { pid, token: randomUUID(), since: new Date().toISOString() };
  try {
    const file = await open(lockPath, 'wx');
    await file.writeFile(JSON.stringify(record));
    await file.close();
  } catch (error) {
    if (errorCode(error) === 'EEXIST') {
      return undefined;
    }
    throw error;
  }
  heldTokens.add(record.token);
  return { release: () => releaseIfOurs(lockPath, record.token) };
}

async function releaseIfOurs(lockPath: string, token: string): Promise<void> {
  heldTokens.delete(token);
  const current = await readJson(lockPath);
  if (isRecord(current) && current.token === token) {
    await rm(lockPath, { force: true });
  }
}

async function isStale(lockPath: string, processInfo: ProcessInfo): Promise<boolean> {
  const current = await readJson(lockPath);
  if (!isRecord(current)) {
    // Unreadable: being written right now, or left empty by a crash. Wait a moment first.
    const facts = await stat(lockPath).catch(() => undefined);
    return facts !== undefined && Date.now() - facts.mtimeMs > UNREADABLE_STALE_MS;
  }
  if (current.pid === processInfo.pid) {
    // Our pid but not our token: a crashed server whose pid this process reused.
    return !heldTokens.has(current.token);
  }
  return !processInfo.isAlive(current.pid);
}

function isRecord(value: unknown): value is LockRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as LockRecord).pid === 'number' &&
    typeof (value as LockRecord).token === 'string'
  );
}
