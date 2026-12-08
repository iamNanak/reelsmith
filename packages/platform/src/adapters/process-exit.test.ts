import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStderrCollector } from '../domain/stderr-collector.js';
import { exitResult, watchAbort } from './process-exit.js';

describe('watchAbort', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends SIGTERM on abort, then SIGKILL 2 s later', () => {
    const kill = vi.fn();
    const controller = new AbortController();
    const watch = watchAbort(kill, controller.signal);
    expect(watch.aborted()).toBe(false);
    controller.abort();
    expect(kill.mock.calls).toEqual([['SIGTERM']]);
    expect(watch.aborted()).toBe(true);
    vi.advanceTimersByTime(1999);
    expect(kill).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(kill.mock.calls).toEqual([['SIGTERM'], ['SIGKILL']]);
  });

  it('kills at once when the signal is already aborted', () => {
    const kill = vi.fn();
    const watch = watchAbort(kill, AbortSignal.abort());
    expect(kill.mock.calls).toEqual([['SIGTERM']]);
    expect(watch.aborted()).toBe(true);
  });

  it('sends nothing once disposed', () => {
    const kill = vi.fn();
    const controller = new AbortController();
    const watch = watchAbort(kill, controller.signal);
    controller.abort();
    watch.dispose();
    vi.advanceTimersByTime(5000);
    expect(kill.mock.calls).toEqual([['SIGTERM']]);
  });

  it('does nothing without a signal', () => {
    const kill = vi.fn();
    const watch = watchAbort(kill, undefined);
    expect(watch.aborted()).toBe(false);
    watch.dispose();
    expect(kill).not.toHaveBeenCalled();
  });
});

describe('exitResult', () => {
  const stderr = createStderrCollector({});
  stderr.push(new TextEncoder().encode('boom\n'));
  const ctx = (aborted = false) => ({
    command: 'ffmpeg -i x',
    stderr,
    abort: { aborted: () => aborted, dispose: () => undefined },
  });

  it('is ok on exit code 0', () => {
    expect(exitResult({ code: 0, signal: null }, ctx())).toEqual({
      ok: true,
      value: { exitCode: 0, stderrTail: 'boom\n' },
    });
  });

  it('maps ENOENT to not-found and other spawn errors to not-executable', () => {
    const base = { code: null, signal: null };
    expect(exitResult({ ...base, spawnErrorCode: 'ENOENT' }, ctx())).toMatchObject({
      ok: false,
      error: { kind: 'not-found', cause: 'ENOENT', command: 'ffmpeg -i x' },
    });
    expect(exitResult({ ...base, spawnErrorCode: 'EACCES' }, ctx())).toMatchObject({
      ok: false,
      error: { kind: 'not-executable', cause: 'EACCES' },
    });
  });

  it('reports an abort before a signal or exit code', () => {
    expect(exitResult({ code: null, signal: 'SIGTERM' }, ctx(true))).toMatchObject({
      ok: false,
      error: { kind: 'aborted' },
    });
  });

  it('maps a signal and a non-zero exit', () => {
    expect(exitResult({ code: null, signal: 'SIGSEGV' }, ctx())).toMatchObject({
      ok: false,
      error: { kind: 'signal', signal: 'SIGSEGV', stderrTail: 'boom\n' },
    });
    expect(exitResult({ code: 3, signal: null }, ctx())).toMatchObject({
      ok: false,
      error: { kind: 'exit', exitCode: 3 },
    });
    expect(exitResult({ code: null, signal: null }, ctx())).toMatchObject({
      ok: false,
      error: { kind: 'exit', exitCode: -1 },
    });
  });
});
