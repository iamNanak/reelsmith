import { describe, expect, it, vi } from 'vitest';
import { createDraftScheduler, type DraftJob } from './draft-scheduler.js';

const a: DraftJob = { key: 'a', window: 0 };
const b: DraftJob = { key: 'b', window: 1 };
const c: DraftJob = { key: 'c', window: 2 };

interface Call {
  job: DraftJob;
  signal: AbortSignal;
  resolve(value: string): void;
  reject(error: Error): void;
}

function setup() {
  const calls: Call[] = [];
  const ready: [DraftJob, string][] = [];
  const failed: [DraftJob, Error][] = [];
  const scheduler = createDraftScheduler<string>({
    fetch: (job, signal) =>
      new Promise<string>((resolve, reject) => {
        calls.push({ job, signal, resolve, reject });
      }),
    onReady: (job, result) => ready.push([job, result]),
    onFailed: (job, error) => failed.push([job, error]),
  });
  return { scheduler, calls, ready, failed };
}

const keys = (calls: Call[]) => calls.map((x) => x.job.key);
const settle = () => new Promise<void>((done) => setTimeout(done, 0));
const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });

describe('draft scheduler', () => {
  it('one at a time, playhead first', async () => {
    const { scheduler, calls, ready } = setup();
    scheduler.want([a, b]);
    expect(keys(calls)).toEqual(['a']);
    calls[0]?.resolve('A');
    await settle();
    expect(ready).toEqual([[a, 'A']]);
    expect(keys(calls)).toEqual(['a', 'b']);
  });

  it('a still-wanted running job is not aborted', () => {
    const { scheduler, calls } = setup();
    scheduler.want([a, b]);
    scheduler.want([a, c]);
    expect(calls[0]?.signal.aborted).toBe(false);
    expect(keys(calls)).toEqual(['a']);
  });

  it('an unwanted running job is aborted and the new one starts', () => {
    const { scheduler, calls } = setup();
    scheduler.want([a]);
    scheduler.want([c]);
    expect(calls[0]?.signal.aborted).toBe(true);
    expect(keys(calls)).toEqual(['a', 'c']);
  });

  it('answer for an unwanted window is dropped', async () => {
    const { scheduler, calls, ready } = setup();
    scheduler.want([a]);
    scheduler.want([c]); // a's answer is already on its way
    calls[0]?.resolve('A');
    calls[1]?.resolve('C');
    await settle();
    expect(ready).toEqual([[c, 'C']]);
  });

  it('an edit during a draft drops the old plan answer (new keys)', async () => {
    const { scheduler, calls, ready } = setup();
    const old: DraftJob = { key: 'plan1|w0', window: 0 };
    const edited: DraftJob = { key: 'plan2|w0', window: 0 };
    scheduler.want([old]);
    scheduler.want([edited]);
    calls[0]?.resolve('OLD');
    await settle();
    expect(ready).toEqual([]);
    calls[1]?.resolve('NEW');
    await settle();
    expect(ready).toEqual([[edited, 'NEW']]);
  });

  it('undo to a fully cached plan (nothing wanted) aborts and drops the answer', async () => {
    const { scheduler, calls, ready } = setup();
    scheduler.want([a]);
    scheduler.want([]);
    expect(calls[0]?.signal.aborted).toBe(true);
    expect(scheduler.busy).toBe(false);
    calls[0]?.resolve('A');
    await settle();
    expect(ready).toEqual([]);
  });

  it('a scrub storm leaves only the last wanted window answered', async () => {
    const { scheduler, calls, ready } = setup();
    for (let w = 0; w < 5; w += 1) scheduler.want([{ key: `w${String(w)}`, window: w }]);
    for (const call of calls) call.resolve(call.job.key);
    await settle();
    expect(ready.map(([job]) => job.key)).toEqual(['w4']);
    expect(calls.filter((x) => x.signal.aborted)).toHaveLength(4);
  });

  it('a failure is retried once, then reported', async () => {
    const { scheduler, calls, failed } = setup();
    scheduler.want([a]);
    calls[0]?.reject(new Error('boom'));
    await settle();
    expect(calls).toHaveLength(2);
    expect(failed).toEqual([]);
    calls[1]?.reject(new Error('boom again'));
    await settle();
    expect(calls).toHaveLength(2);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.[0]).toEqual(a);
    expect(failed[0]?.[1].message).toBe('boom again');
  });

  it('after a failure the next wanted job runs', async () => {
    const { scheduler, calls } = setup();
    scheduler.want([a, b]);
    calls[0]?.reject(new Error('x'));
    await settle();
    calls[1]?.reject(new Error('x'));
    await settle();
    expect(keys(calls)).toEqual(['a', 'a', 'b']);
  });

  it('an abort is never retried or reported', async () => {
    const { scheduler, calls, failed } = setup();
    scheduler.want([a]);
    calls[0]?.reject(abortError());
    await settle();
    expect(calls).toHaveLength(1);
    expect(failed).toEqual([]);
  });

  it('a failure of an unwanted job is not reported', async () => {
    const { scheduler, calls, failed } = setup();
    scheduler.want([a]);
    scheduler.want([c]);
    calls[0]?.reject(new Error('late'));
    await settle();
    expect(failed).toEqual([]);
    expect(keys(calls)).toEqual(['a', 'c']);
  });

  it('stop aborts and ignores later answers', async () => {
    const { scheduler, calls, ready, failed } = setup();
    scheduler.want([a, b]);
    scheduler.stop();
    expect(calls[0]?.signal.aborted).toBe(true);
    expect(scheduler.busy).toBe(false);
    calls[0]?.resolve('A');
    await settle();
    expect(ready).toEqual([]);
    expect(failed).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('uses a custom isAbort', async () => {
    const failed = vi.fn();
    const scheduler = createDraftScheduler<string>({
      fetch: () => Promise.reject(new Error('cancelled')),
      onReady: vi.fn(),
      onFailed: failed,
      isAbort: (error) => error instanceof Error && error.message === 'cancelled',
    });
    scheduler.want([a]);
    await settle();
    expect(failed).not.toHaveBeenCalled();
  });

  describe('callbacks that throw', () => {
    it('a throwing onReady is not retried, runs once and reports the failure once', async () => {
      const fetch = vi.fn((job: DraftJob) => Promise.resolve(job.key.toUpperCase()));
      const onReady = vi.fn(() => {
        throw new Error('append failed');
      });
      const failed: [DraftJob, Error][] = [];
      const scheduler = createDraftScheduler<string>({
        fetch,
        onReady,
        onFailed: (job, error) => failed.push([job, error]),
      });
      scheduler.want([a, b]);
      await settle();
      expect(fetch.mock.calls.map(([job]) => job.key)).toEqual(['a', 'b']);
      expect(onReady).toHaveBeenCalledTimes(2);
      expect(failed.map(([job, error]) => [job.key, error.message])).toEqual([
        ['a', 'append failed'],
        ['b', 'append failed'],
      ]);
      expect(scheduler.busy).toBe(false);
    });

    it('a throwing onFailed does not reject and the next job still runs', async () => {
      const rejections: unknown[] = [];
      const record = (reason: unknown) => rejections.push(reason);
      process.on('unhandledRejection', record);
      const fetch = vi.fn((job: DraftJob) =>
        job.key === 'a' ? Promise.reject(new Error('engine down')) : Promise.resolve('B'),
      );
      const onReady = vi.fn();
      const onFailed = vi.fn(() => {
        throw new Error('badge broke');
      });
      const scheduler = createDraftScheduler<string>({ fetch, onReady, onFailed });
      scheduler.want([a, b]);
      await settle();
      await settle();
      process.off('unhandledRejection', record);
      expect(onFailed).toHaveBeenCalledTimes(1);
      expect(onReady).toHaveBeenCalledWith(b, 'B');
      expect(rejections).toEqual([]);
    });
  });
});
