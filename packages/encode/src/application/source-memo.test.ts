import { engineError, err, ok } from '@reelsmith/schema';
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
});
