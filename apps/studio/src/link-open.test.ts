import { describe, expect, it, vi } from 'vitest';
import { LINK_STORAGE_KEY, type LinkIo } from './link-jobs.js';
import { downloading, LINK_BUSY, linkControls, openLink, resumeOpenLink } from './link-open.js';
import { createStore, type StudioState } from './store.js';

function fakeIo(over: Partial<LinkIo> = {}, saved?: string) {
  const data = new Map<string, string>(saved === undefined ? [] : [[LINK_STORAGE_KEY, saved]]);
  const io: LinkIo = {
    openLink: vi.fn().mockResolvedValue({ ok: true, jobId: 'dj-1' }),
    cancel: vi.fn().mockResolvedValue({ ok: true }),
    follow: vi.fn().mockResolvedValue({ state: 'succeeded', download: { path: '/src/a.mp4' } }),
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
  return io;
}

const req = { url: 'https://youtu.be/abc' };

describe('openLink', () => {
  it('shows the download in the analyze phase, then opens the file', async () => {
    const store = createStore();
    let during: Partial<StudioState> = {};
    const io = fakeIo({
      follow: vi.fn(() => {
        during = { phase: store.get().phase, busy: store.get().busy };
        return Promise.resolve({ state: 'succeeded', download: { path: '/src/a.mp4' } });
      }),
    });
    const open = vi.fn();
    await openLink(store, { req, open }, io);
    expect(during).toEqual({ phase: 'analyzing', busy: LINK_BUSY });
    expect(open).toHaveBeenCalledWith({ path: '/src/a.mp4' });
  });

  it('goes back to the start screen when the download fails or is cancelled', async () => {
    const store = createStore();
    const io = fakeIo({ follow: vi.fn().mockResolvedValue({ state: 'cancelled' }) });
    const open = vi.fn();
    await openLink(store, { req, open }, io);
    expect(open).not.toHaveBeenCalled();
    expect(store.get().phase).toBe('empty');
    expect(store.get().busy).toBeUndefined();
    expect(store.get().toast?.text).toBe('Download cancelled');
  });

  it('does not open the file when another open took over the screen meanwhile', async () => {
    const store = createStore();
    const io = fakeIo({
      follow: vi.fn(() => {
        store.set({ phase: 'analyzing', busy: 'Analysing the clip' });
        return Promise.resolve({ state: 'succeeded', download: { path: '/src/a.mp4' } });
      }),
    });
    const open = vi.fn();
    await openLink(store, { req, open }, io);
    expect(open).not.toHaveBeenCalled();
    expect(store.get().busy).toBe('Analysing the clip');
  });

  it('ignores a second start while a download shows', async () => {
    const store = createStore();
    store.set({ phase: 'analyzing', busy: LINK_BUSY });
    const io = fakeIo();
    await openLink(store, { req, open: vi.fn() }, io);
    expect(io.openLink).not.toHaveBeenCalled();
  });
});

describe('resumeOpenLink', () => {
  const saved = JSON.stringify({ url: req.url, jobId: 'dj-1' });

  it('does nothing without a saved download', async () => {
    const store = createStore();
    const io = fakeIo();
    await resumeOpenLink(store, vi.fn(), io);
    expect(io.follow).not.toHaveBeenCalled();
    expect(store.get().phase).toBe('empty');
  });

  it('follows the saved download in the analyze phase and opens the file', async () => {
    const store = createStore();
    let phase: string | undefined;
    const io = fakeIo(
      {
        follow: vi.fn(() => {
          phase = store.get().phase;
          return Promise.resolve({ state: 'succeeded', download: { path: '/src/a.mp4' } });
        }),
      },
      saved,
    );
    const open = vi.fn();
    await resumeOpenLink(store, open, io);
    expect(phase).toBe('analyzing');
    expect(open).toHaveBeenCalledWith({ path: '/src/a.mp4' });
  });

  it('leaves the screen alone when something else is already open', async () => {
    const store = createStore();
    store.set({ phase: 'ready' });
    const io = fakeIo({}, saved);
    await resumeOpenLink(store, vi.fn(), io);
    expect(io.follow).not.toHaveBeenCalled();
    expect(store.get().phase).toBe('ready');
  });

  it('returns to the start screen when the saved download failed', async () => {
    const store = createStore();
    const io = fakeIo({ follow: vi.fn().mockResolvedValue({ state: 'failed' }) }, saved);
    await resumeOpenLink(store, vi.fn(), io);
    expect(store.get().phase).toBe('empty');
    expect(store.get().busy).toBeUndefined();
  });
});

describe('downloading', () => {
  it('is true only while the download owns the analyze phase', () => {
    const base = createStore().get();
    expect(downloading({ ...base, phase: 'analyzing', busy: LINK_BUSY })).toBe(true);
    expect(downloading({ ...base, phase: 'analyzing', busy: 'Analysing the clip' })).toBe(false);
    expect(downloading(base)).toBe(false);
  });
});

describe('linkControls', () => {
  const base = createStore().get();

  it('shows the bar and Cancel while a download runs, even before its job id (Starting…)', () => {
    const state = { ...base, phase: 'analyzing' as const, busy: LINK_BUSY };
    expect(linkControls(state, false)).toEqual({ bar: true, cancel: true, reconnect: false });
    expect(linkControls(state, true)).toEqual({ bar: true, cancel: true, reconnect: false });
  });

  it('offers Reconnect and Cancel for a saved download on the start screen', () => {
    expect(linkControls(base, true)).toEqual({ bar: true, cancel: true, reconnect: true });
  });

  it('shows only the bar while a clip analyses, and nothing when idle or editing', () => {
    const analysing = { ...base, phase: 'analyzing' as const, busy: 'Analysing the clip' };
    expect(linkControls(analysing, true)).toEqual({ bar: true, cancel: false, reconnect: false });
    expect(linkControls(base, false)).toEqual({ bar: false, cancel: false, reconnect: false });
    const ready = { ...base, phase: 'ready' as const };
    expect(linkControls(ready, true)).toEqual({ bar: false, cancel: false, reconnect: false });
  });
});

describe('openLink keeps the title', () => {
  it('passes the downloaded title on to open', async () => {
    const store = createStore();
    const io = fakeIo({
      follow: vi.fn().mockResolvedValue({
        state: 'succeeded',
        download: { path: '/src/a.mp4', title: 'A talk' },
      }),
    });
    const open = vi.fn();
    await openLink(store, { req, open }, io);
    expect(open).toHaveBeenCalledWith({ path: '/src/a.mp4', title: 'A talk' });
  });
});
