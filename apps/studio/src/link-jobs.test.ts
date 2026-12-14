import { describe, expect, it, vi } from 'vitest';
import { jobView, type JobView } from './api.js';
import { cancelLink, LINK_STORAGE_KEY, resumeLink, startLink, type LinkIo } from './link-jobs.js';
import { createStore } from './store.js';

function fakeIo(over: Partial<LinkIo> = {}) {
  const data = new Map<string, string>();
  const io: LinkIo = {
    openLink: vi.fn().mockResolvedValue({ ok: true, jobId: 'dj-1', title: 'A talk' }),
    cancel: vi.fn().mockResolvedValue({ ok: true }),
    follow: vi
      .fn()
      .mockResolvedValue({ state: 'succeeded', download: { path: '/src/youtube/abc.mp4' } }),
    storage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
      removeItem: (k: string) => {
        data.delete(k);
      },
    },
    ...over,
  };
  return { io, data };
}

const req = { url: 'https://youtu.be/abc', from: '1:00' };

describe('startLink', () => {
  it('returns the path at once when the video is already there', async () => {
    const store = createStore();
    const { io, data } = fakeIo({
      openLink: vi.fn().mockResolvedValue({ ok: true, state: 'succeeded', path: '/a.mp4' }),
    });
    expect(await startLink(store, req, io)).toBe('/a.mp4');
    expect(io.follow).not.toHaveBeenCalled();
    expect(data.has(LINK_STORAGE_KEY)).toBe(false);
  });

  it('follows a queued job, shows progress, clears storage and returns the path', async () => {
    const store = createStore();
    let during: JobView | undefined;
    let saved: string | null | undefined;
    const { io, data } = fakeIo();
    io.follow = vi.fn((_id: string, onProgress: (j: JobView) => void) => {
      saved = data.get(LINK_STORAGE_KEY);
      onProgress(jobView({ jobId: 'dj-1', state: 'running', stage: 'downloading', percent: 42 }));
      during = store.get().analyzeJob;
      return Promise.resolve({ state: 'succeeded', download: { path: '/src/x.mp4' } });
    });
    expect(await startLink(store, req, io)).toBe('/src/x.mp4');
    expect(during).toMatchObject({ stage: 'Downloading', percent: 42 });
    expect(JSON.parse(saved ?? '{}')).toMatchObject({ jobId: 'dj-1', url: req.url, from: '1:00' });
    expect(data.get(LINK_STORAGE_KEY)).toBeUndefined();
    expect(store.get().analyzeJob).toBeUndefined();
  });

  it('toasts the studio hint when the tool refuses', async () => {
    const store = createStore();
    const error = { code: 'DOWNLOADER_MISSING', message: 'No yt-dlp.', hint: 'agent words' };
    const { io } = fakeIo({ openLink: vi.fn().mockResolvedValue({ ok: false, error }) });
    expect(await startLink(store, req, io)).toBeUndefined();
    expect(store.get().toast?.kind).toBe('error');
    expect(store.get().toast?.text).toContain('brew install yt-dlp');
  });

  it('toasts the error of a failed job and clears storage', async () => {
    const store = createStore();
    const error = { code: 'DISK_FULL', message: 'Disk full.', hint: 'x' };
    const { io, data } = fakeIo({
      follow: vi.fn().mockResolvedValue({ state: 'failed', error }),
    });
    expect(await startLink(store, req, io)).toBeUndefined();
    expect(store.get().toast?.text).toContain('Free some disk space');
    expect(data.get(LINK_STORAGE_KEY)).toBeUndefined();
    expect(store.get().analyzeJob).toBeUndefined();
  });

  it('says so when the download was cancelled', async () => {
    const store = createStore();
    const { io, data } = fakeIo({ follow: vi.fn().mockResolvedValue({ state: 'cancelled' }) });
    expect(await startLink(store, req, io)).toBeUndefined();
    expect(store.get().toast?.text).toBe('Download cancelled');
    expect(data.get(LINK_STORAGE_KEY)).toBeUndefined();
  });

  it('still works when storage is unavailable', async () => {
    const store = createStore();
    const { io } = fakeIo({
      storage: {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
        removeItem: () => {
          throw new Error('blocked');
        },
      },
    });
    expect(await startLink(store, req, io)).toBe('/src/youtube/abc.mp4');
  });

  it('toasts when the progress stream is lost', async () => {
    const store = createStore();
    const { io } = fakeIo({ follow: vi.fn().mockRejectedValue(new Error('lost')) });
    expect(await startLink(store, req, io)).toBeUndefined();
    expect(store.get().toast?.kind).toBe('error');
  });
});

describe('cancelLink', () => {
  it('cancels the saved job', async () => {
    const { io, data } = fakeIo();
    data.set(LINK_STORAGE_KEY, JSON.stringify({ url: 'u', jobId: 'dj-9' }));
    await cancelLink(io);
    expect(io.cancel).toHaveBeenCalledWith('dj-9');
  });

  it('does nothing when no download is saved', async () => {
    const { io } = fakeIo();
    await cancelLink(io);
    expect(io.cancel).not.toHaveBeenCalled();
  });
});

describe('resumeLink', () => {
  it('follows the saved job after a reload and opens the file', async () => {
    const store = createStore();
    const { io, data } = fakeIo();
    data.set(LINK_STORAGE_KEY, JSON.stringify({ url: 'u', jobId: 'dj-1' }));
    const open = vi.fn();
    await resumeLink(store, open, io);
    expect(io.follow).toHaveBeenCalledWith('dj-1', expect.any(Function));
    expect(open).toHaveBeenCalledWith('/src/youtube/abc.mp4');
    expect(data.get(LINK_STORAGE_KEY)).toBeUndefined();
  });

  it('clears a job the server no longer knows', async () => {
    const store = createStore();
    const { io, data } = fakeIo({
      follow: vi
        .fn()
        .mockResolvedValue({ ok: false, error: { code: 'JOB_NOT_FOUND', message: 'x' } }),
    });
    data.set(LINK_STORAGE_KEY, JSON.stringify({ url: 'u', jobId: 'dj-1' }));
    const open = vi.fn();
    await resumeLink(store, open, io);
    expect(open).not.toHaveBeenCalled();
    expect(data.get(LINK_STORAGE_KEY)).toBeUndefined();
  });

  it('does nothing when nothing is saved or storage is broken', async () => {
    const store = createStore();
    const open = vi.fn();
    await resumeLink(store, open, fakeIo().io);
    await resumeLink(store, open, {
      ...fakeIo().io,
      storage: {
        getItem: () => {
          throw new Error('x');
        },
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    });
    expect(open).not.toHaveBeenCalled();
  });
});
