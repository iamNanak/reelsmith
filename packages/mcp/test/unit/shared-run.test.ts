import { ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { SharedRun } from '../../src/application/shared-run.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('SharedRun', () => {
  it('a run that throws with nobody waiting is never an unhandled rejection', async () => {
    const run = new SharedRun<number>('k', 'n', () => Promise.reject(new Error('late bug')));
    await tick();
    expect(run.finished).toBe(true);
  });

  it('a replaced run that throws later answers its waiter once, as replaced', async () => {
    let fail: (error: Error) => void = () => undefined;
    const run = new SharedRun<number>(
      'k',
      'n',
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    const waiting = run.join(new AbortController().signal);
    run.supersede();
    fail(new Error('unwinding'));
    expect(await waiting).toMatchObject({
      ok: false,
      error: { message: 'A newer draft replaced this one.' },
    });
    await tick();
  });

  it('a waiter gets the result', async () => {
    const run = new SharedRun<number>('k', 'n', () => Promise.resolve(ok(5)));
    expect(await run.join(new AbortController().signal)).toEqual(ok(5));
  });
});
