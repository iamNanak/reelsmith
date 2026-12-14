import type { Analysis } from '@reelsmith/schema';
import { describe, expect, it, vi } from 'vitest';
import {
  LAST_CLIP_KEY,
  forgetLastClip,
  loadLastClip,
  rememberLastClip,
  rememberOpenClip,
  resumeLastClip,
  type ResumeIo,
} from './last-clip.js';
import { createStore } from './store.js';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
}

const throwing = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('full');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

describe('remembering the last clip', () => {
  it('saves, loads and forgets the analysis id', () => {
    const storage = fakeStorage();
    expect(loadLastClip(storage)).toBeUndefined();
    rememberLastClip('an-1', storage);
    expect(storage.data.get(LAST_CLIP_KEY)).toBe('an-1');
    expect(loadLastClip(storage)).toBe('an-1');
    rememberLastClip('an-2', storage);
    expect(loadLastClip(storage)).toBe('an-2');
    forgetLastClip(storage);
    expect(loadLastClip(storage)).toBeUndefined();
  });

  it('treats an empty value as nothing saved', () => {
    expect(loadLastClip(fakeStorage({ [LAST_CLIP_KEY]: '' }))).toBeUndefined();
  });

  it('never throws when storage is blocked, full or missing', () => {
    expect(loadLastClip(throwing)).toBeUndefined();
    expect(() => {
      rememberLastClip('an-1', throwing);
      forgetLastClip(throwing);
      rememberLastClip('an-1', undefined);
      forgetLastClip(undefined);
    }).not.toThrow();
    expect(loadLastClip(undefined)).toBeUndefined();
  });
});

function io(storage: ReturnType<typeof fakeStorage>, over: Partial<ResumeIo> = {}): ResumeIo {
  return {
    storage,
    exists: vi.fn(() => Promise.resolve(true)),
    open: vi.fn(() => Promise.resolve(true)),
    ...over,
  };
}

describe('resumeLastClip', () => {
  it('does nothing when no clip was open', async () => {
    const deps = io(fakeStorage());
    await resumeLastClip(deps);
    expect(deps.exists).not.toHaveBeenCalled();
    expect(deps.open).not.toHaveBeenCalled();
  });

  it('reopens the remembered clip and keeps it', async () => {
    const storage = fakeStorage({ [LAST_CLIP_KEY]: 'an-1' });
    const deps = io(storage);
    await resumeLastClip(deps);
    expect(deps.open).toHaveBeenCalledWith('an-1');
    expect(loadLastClip(storage)).toBe('an-1');
  });

  it('forgets an id the engine no longer knows, without trying to open it', async () => {
    const storage = fakeStorage({ [LAST_CLIP_KEY]: 'gone' });
    const deps = io(storage, { exists: () => Promise.resolve(false) });
    await resumeLastClip(deps);
    expect(deps.open).not.toHaveBeenCalled();
    expect(loadLastClip(storage)).toBeUndefined();
  });

  it('forgets the id when the check throws', async () => {
    const storage = fakeStorage({ [LAST_CLIP_KEY]: 'an-1' });
    await resumeLastClip(io(storage, { exists: () => Promise.reject(new Error('offline')) }));
    expect(loadLastClip(storage)).toBeUndefined();
  });

  it('forgets the id when reopening fails', async () => {
    const storage = fakeStorage({ [LAST_CLIP_KEY]: 'an-1' });
    await resumeLastClip(io(storage, { open: () => Promise.resolve(false) }));
    expect(loadLastClip(storage)).toBeUndefined();
  });
});

describe('rememberOpenClip', () => {
  const analysis = (id: string) => ({ id }) as unknown as Analysis;

  it('saves the clip once it is ready, and the next one replaces it', () => {
    const storage = fakeStorage();
    const store = createStore();
    rememberOpenClip(store, storage);
    store.set({ phase: 'analyzing' });
    expect(loadLastClip(storage)).toBeUndefined();
    store.set({ phase: 'ready', analysis: analysis('an-1') });
    expect(loadLastClip(storage)).toBe('an-1');
    store.set({ phase: 'analyzing' });
    store.set({ phase: 'ready', analysis: analysis('an-2') });
    expect(loadLastClip(storage)).toBe('an-2');
  });

  it('also saves a long source waiting on Pick a moment', () => {
    const storage = fakeStorage();
    const store = createStore();
    rememberOpenClip(store, storage);
    store.set({ phase: 'picking', analysis: analysis('an-long') });
    expect(loadLastClip(storage)).toBe('an-long');
  });

  it('keeps the old clip when another open fails', () => {
    const storage = fakeStorage();
    const store = createStore();
    rememberOpenClip(store, storage);
    store.set({ phase: 'ready', analysis: analysis('an-1') });
    store.set({ phase: 'analyzing' });
    store.set({ phase: 'empty' });
    expect(loadLastClip(storage)).toBe('an-1');
  });
});
