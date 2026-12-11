import { describe, expect, it, vi } from 'vitest';
import { jobView, type JobView } from './api.js';
import {
  cancelInstall,
  INSTALLS_STORAGE_KEY,
  resumeInstalls,
  startInstall,
  type InstallIo,
} from './install-jobs.js';
import { createStore } from './store.js';

function fakeIo(over: Partial<InstallIo> = {}) {
  const data = new Map<string, string>();
  const io = {
    install: vi.fn().mockResolvedValue({ ok: true, jobId: 'ij-1', state: 'running' }),
    assets: vi.fn().mockResolvedValue({ ok: true, musicTracks: [], downloads: [] }),
    cancel: vi.fn().mockResolvedValue({ ok: true }),
    follow: vi.fn().mockResolvedValue({ state: 'succeeded' }),
    storage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
    },
    ...over,
  };
  return { io: io, mocks: io, data };
}

const sel = { ids: ['music:a'] };

describe('panelTick', () => {
  it('bumps on add, error and remove but not on progress', async () => {
    const store = createStore();
    const ticks: number[] = [];
    const { io } = fakeIo({
      follow: vi.fn((_id: string, onProgress: (j: JobView) => void) => {
        ticks.push(store.get().panelTick);
        onProgress(jobView({ jobId: 'ij-1', state: 'running', stage: 'download', percent: 40 }));
        ticks.push(store.get().panelTick);
        return Promise.resolve({ state: 'succeeded' });
      }),
    });
    await startInstall(store, sel, io);
    expect(ticks[0]).toBe(1);
    expect(ticks[1]).toBe(ticks[0]);
    expect(store.get().panelTick).toBeGreaterThan(ticks[1] ?? 0);
    const failing = fakeIo({
      follow: vi.fn().mockResolvedValue({ state: 'failed', error: { code: 'ASSET_CHECKSUM' } }),
    });
    const before = store.get().panelTick;
    await startInstall(store, sel, failing.io);
    expect(store.get().panelTick).toBe(before + 2);
  });
});

describe('startInstall', () => {
  it('follows the job and refreshes assets', async () => {
    const store = createStore();
    let during = -1;
    const { io, mocks, data } = fakeIo({
      follow: vi.fn((_id: string, onProgress: (j: JobView) => void) => {
        onProgress(jobView({ jobId: 'ij-1', state: 'running', stage: 'download', percent: 40 }));
        during = store.get().installs[0]?.percent ?? -1;
        return Promise.resolve({ state: 'succeeded' });
      }),
    });
    await startInstall(store, sel, io);
    expect(during).toBe(40);
    expect(store.get().installs).toEqual([]);
    expect(mocks.assets).toHaveBeenCalledTimes(1);
    expect(data.get(INSTALLS_STORAGE_KEY)).toBe('[]');
  });

  it('a failed job keeps the run with its error text', async () => {
    const store = createStore();
    const { io } = fakeIo({
      follow: vi.fn().mockResolvedValue({ state: 'failed', error: { code: 'ASSET_CHECKSUM' } }),
    });
    await startInstall(store, sel, io);
    expect(store.get().installs[0]?.error).toBe('Download was corrupted — Retry');
  });

  it('a lost progress stream keeps the run with a retry text', async () => {
    const store = createStore();
    const { io } = fakeIo({ follow: vi.fn().mockRejectedValue(new Error('lost')) });
    await startInstall(store, sel, io);
    expect(store.get().installs[0]?.error).toBe('Lost the download progress — Retry');
  });

  it('the same key while running does not call install twice', async () => {
    const store = createStore();
    const { io, mocks } = fakeIo({ follow: vi.fn(() => new Promise<never>(() => undefined)) });
    void startInstall(store, sel, io);
    await vi.waitFor(() => {
      expect(store.get().installs).toHaveLength(1);
    });
    await startInstall(store, sel, io);
    expect(mocks.install).toHaveBeenCalledTimes(1);
  });

  it('an already installed answer refreshes without a run', async () => {
    const store = createStore();
    const { io, mocks } = fakeIo({
      install: vi.fn().mockResolvedValue({ ok: true, installed: ['music:a'] }),
    });
    await startInstall(store, sel, io);
    expect(store.get().installs).toEqual([]);
    expect(mocks.assets).toHaveBeenCalledTimes(1);
  });
});

describe('install outcomes', () => {
  it('an installed answer clears an errored run and its saved copy', async () => {
    const store = createStore();
    const { io, data } = fakeIo({
      follow: vi.fn().mockRejectedValue(new Error('lost')),
    });
    await startInstall(store, sel, io);
    expect(store.get().installs[0]?.error).toBeDefined();
    (io.install as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      installed: ['music:a'],
    });
    await startInstall(store, sel, io);
    expect(store.get().installs).toEqual([]);
    expect(data.get(INSTALLS_STORAGE_KEY)).toBe('[]');
  });

  it.each([
    ['cancelled', { state: 'cancelled' }],
    ['failed with ABORTED', { state: 'failed', error: { code: 'ABORTED' } }],
  ])('%s removes the run', async (_name, result) => {
    const store = createStore();
    const { io, data } = fakeIo({ follow: vi.fn().mockResolvedValue(result) });
    await startInstall(store, sel, io);
    expect(store.get().installs).toEqual([]);
    expect(data.get(INSTALLS_STORAGE_KEY)).toBe('[]');
    expect(store.get().toast?.text).toBe('Download cancelled — Install again resumes it');
  });
});

describe('resumeInstalls and cancelInstall', () => {
  it('resumeInstalls follows saved jobs', () => {
    const store = createStore();
    const { io, mocks, data } = fakeIo({
      follow: vi.fn(() => new Promise<never>(() => undefined)),
    });
    data.set(
      INSTALLS_STORAGE_KEY,
      '[{"key":"music:a","selection":{"ids":["music:a"]},"jobId":"ij-9"}]',
    );
    resumeInstalls(store, io);
    expect(mocks.follow).toHaveBeenCalledWith('ij-9', expect.any(Function));
    expect(store.get().installs[0]?.jobId).toBe('ij-9');
  });

  it('cancelInstall calls cancel with the run jobId', async () => {
    const store = createStore();
    const { io, mocks } = fakeIo({ follow: vi.fn(() => new Promise<never>(() => undefined)) });
    void startInstall(store, sel, io);
    await vi.waitFor(() => {
      expect(store.get().installs).toHaveLength(1);
    });
    await cancelInstall(store, 'music:a', io);
    expect(mocks.cancel).toHaveBeenCalledWith('ij-1');
  });
});
