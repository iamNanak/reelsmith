import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createSourceMemo } from './source-memo.js';

const counting = <T>(value: T) => {
  let calls = 0;
  const make = () => {
    calls += 1;
    return Promise.resolve(ok(value));
  };
  return { make, calls: () => calls };
};

describe('createSourceMemo', () => {
  it('makes a value once per key', async () => {
    const memo = createSourceMemo();
    const made = counting(7);
    const [a, b] = [await memo.once('k', made.make), await memo.once('k', made.make)];
    expect(a).toEqual(ok(7));
    expect(b).toEqual(ok(7));
    expect(made.calls()).toBe(1);
  });

  it('shares one run between callers that ask at the same time', async () => {
    const memo = createSourceMemo();
    const made = counting('x');
    await Promise.all([memo.once('k', made.make), memo.once('k', made.make)]);
    expect(made.calls()).toBe(1);
  });

  it('does not keep an error: the next call makes it again', async () => {
    const memo = createSourceMemo();
    let calls = 0;
    const make = () => {
      calls += 1;
      return Promise.resolve(calls === 1 ? err(engineError('ABORTED', 'stop')) : ok(1));
    };
    expect((await memo.once('k', make)).ok).toBe(false);
    expect(await memo.once('k', make)).toEqual(ok(1));
    expect(calls).toBe(2);
  });

  it('does not keep a rejected run', async () => {
    const memo = createSourceMemo();
    await expect(memo.once('k', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(await memo.once('k', () => Promise.resolve(ok(2)))).toEqual(ok(2));
  });

  it('keeps at most max keys, dropping the least recently used', async () => {
    const memo = createSourceMemo(8);
    const first = counting(0);
    await memo.once('k0', first.make);
    for (let i = 1; i <= 8; i += 1) await memo.once(`k${String(i)}`, counting(i).make);
    await memo.once('k0', first.make);
    expect(first.calls()).toBe(2);
  });

  it('a recent use keeps a key alive', async () => {
    const memo = createSourceMemo(2);
    const first = counting(0);
    await memo.once('a', first.make);
    await memo.once('b', counting(1).make);
    await memo.once('a', first.make);
    await memo.once('c', counting(2).make);
    await memo.once('a', first.make);
    expect(first.calls()).toBe(1);
  });

  it("one caller's abort answers only that caller; the run goes on for the others", async () => {
    const memo = createSourceMemo();
    let runSignal: AbortSignal | undefined;
    let finish: (value: number) => void = () => undefined;
    const make = (signal: AbortSignal) => {
      runSignal = signal;
      return new Promise<Result<number, EngineError>>((resolve) => {
        finish = (value) => {
          resolve(ok(value));
        };
      });
    };
    const draft = new AbortController();
    const a = memo.once('k', make, draft.signal);
    const b = memo.once('k', make);
    draft.abort();
    expect(await a).toEqual(err(engineError('ABORTED', 'The encode was cancelled.')));
    expect(runSignal?.aborted).toBe(false);
    finish(5);
    expect(await b).toEqual(ok(5));
    expect(await memo.once('k', make)).toEqual(ok(5)); // kept: make ran once
  });

  it('stops the run when every caller gave up, and does not keep it', async () => {
    const memo = createSourceMemo();
    const signals: AbortSignal[] = [];
    const make = (signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<Result<number, EngineError>>((resolve) => {
        signal.addEventListener('abort', () => {
          resolve(err(engineError('ABORTED', 'killed')));
        });
      });
    };
    const [one, two] = [new AbortController(), new AbortController()];
    const a = memo.once('k', make, one.signal);
    const b = memo.once('k', make, two.signal);
    one.abort();
    expect(signals[0]?.aborted).toBe(false);
    two.abort();
    expect((await a).ok).toBe(false);
    expect((await b).ok).toBe(false);
    expect(signals[0]?.aborted).toBe(true);
    void memo.once('k', make);
    expect(signals).toHaveLength(2);
    expect(signals[1]?.aborted).toBe(false);
  });

  it('answers an already aborted caller at once without keeping its run', async () => {
    const memo = createSourceMemo();
    const made = counting(3);
    expect((await memo.once('k', made.make, AbortSignal.abort())).ok).toBe(false);
    expect(await memo.once('k', made.make)).toEqual(ok(3));
    expect(made.calls()).toBe(2);
  });
});
