import { engineError } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { applyJobEvent, isReusable, isTerminal, jobIdFor, type Job, type JobEvent } from './job.js';

const T = '2026-12-07T00:00:00.000Z';

const queued: Job = {
  id: 'rj-abc',
  kind: 'render',
  key: 'pl-1',
  state: 'queued',
  stage: 'queued',
  percent: 0,
  ownerPid: 1,
  createdAt: T,
  updatedAt: T,
  input: { planId: 'pl-1' },
};

function run(job: Job, ...events: JobEvent[]): Job {
  return events.reduce((current, event) => {
    const next = applyJobEvent(current, event, T);
    if (!next.ok) {
      throw new Error(next.error);
    }
    return next.value;
  }, job);
}

describe('applyJobEvent', () => {
  it('runs queued → running → succeeded with progress', () => {
    const done = run(
      queued,
      { type: 'start', outputPaths: ['/r/take1.mp4'] },
      { type: 'progress', stage: 'render', percent: 40 },
      { type: 'succeed', result: { outputPath: '/r/take1.mp4' } },
    );
    expect(done).toMatchObject({ state: 'succeeded', percent: 100, outputPath: '/r/take1.mp4' });
  });

  it('never lets progress go backwards or reach 100 before success', () => {
    const job = run(
      queued,
      { type: 'start' },
      { type: 'progress', stage: 'a', percent: 50 },
      { type: 'progress', stage: 'b', percent: 20 },
    );
    expect(job.percent).toBe(50);
    expect(run(job, { type: 'progress', stage: 'c', percent: 140 }).percent).toBe(99);
  });

  it('lets a queued job be cancelled or failed', () => {
    expect(run(queued, { type: 'cancel' }).state).toBe('cancelled');
    const failed = run(queued, { type: 'fail', error: engineError('SERVER_RESTARTED', 'x') });
    expect(failed.error?.code).toBe('SERVER_RESTARTED');
  });

  it('rejects illegal transitions', () => {
    expect(applyJobEvent(queued, { type: 'progress', stage: 'x', percent: 1 }, T).ok).toBe(false);
    expect(applyJobEvent(queued, { type: 'succeed', result: {} }, T).ok).toBe(false);
    const running = run(queued, { type: 'start' });
    expect(applyJobEvent(running, { type: 'start' }, T).ok).toBe(false);
  });

  it('never changes a terminal job', () => {
    const cancelled = run(queued, { type: 'cancel' });
    expect(applyJobEvent(cancelled, { type: 'cancel' }, T).ok).toBe(false);
    expect(isTerminal(cancelled.state)).toBe(true);
  });
});

describe('job ids and reuse', () => {
  it('is deterministic and numbers forced attempts', () => {
    expect(jobIdFor('render', 'abcdef0123456789', 1)).toBe('rj-abcdef012345');
    expect(jobIdFor('analyze', 'abcdef0123456789', 3)).toBe('aj-abcdef012345-3');
  });

  it('reuses live and successful jobs only', () => {
    expect(isReusable(queued)).toBe(true);
    expect(isReusable(run(queued, { type: 'cancel' }))).toBe(false);
  });
});
