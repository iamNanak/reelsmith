import { createHash } from 'node:crypto';
import type { Clock } from '../ports/clock.port.js';
import type { ProcessInfo } from '../ports/job-store.port.js';
import type { Hasher } from '../ports/work-store.port.js';
import { errorCode } from './fs-atomic.js';

export function createSystemClock(): Clock {
  return {
    now: () => Date.now(),
    isoNow: () => new Date().toISOString(),
    delay: (ms, signal) =>
      new Promise((resolve) => {
        if (signal?.aborted === true) {
          resolve();
          return;
        }
        const done = (): void => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', done);
          resolve();
        };
        const timer = setTimeout(done, Math.max(0, ms));
        signal?.addEventListener('abort', done, { once: true });
      }),
  };
}

export function createNodeProcessInfo(): ProcessInfo {
  return {
    pid: process.pid,
    isAlive: (pid) => {
      try {
        process.kill(pid, 0); // signal 0 only checks the process exists
        return true;
      } catch (error) {
        return errorCode(error) === 'EPERM'; // exists, owned by another user
      }
    },
  };
}

export function createNodeHasher(): Hasher {
  return { sha256Hex: (text) => createHash('sha256').update(text, 'utf8').digest('hex') };
}
