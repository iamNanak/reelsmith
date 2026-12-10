import { describe, expect, it } from 'vitest';
import { withDeadline } from '../../src/adapters/broll/deadline.js';

const aborted = (signal: AbortSignal) =>
  new Promise<string>((resolve) => {
    signal.addEventListener('abort', () => {
      resolve('stopped');
    });
  });

describe('withDeadline', () => {
  it('stops the work after its time', async () => {
    expect(await withDeadline(undefined, 20, aborted)).toBe('stopped');
  });

  it('stops the work when the caller does, even one already stopped', async () => {
    const caller = new AbortController();
    const pending = withDeadline(caller.signal, 60_000, aborted);
    caller.abort();
    expect(await pending).toBe('stopped');
    expect(await withDeadline(caller.signal, 60_000, (s) => Promise.resolve(s.aborted))).toBe(true);
  });

  it('gives the work its result when it finishes in time', async () => {
    expect(await withDeadline(undefined, 60_000, () => Promise.resolve(7))).toBe(7);
  });
});
