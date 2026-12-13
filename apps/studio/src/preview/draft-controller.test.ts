import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { DraftAsk, DraftReply } from '../api.js';
import {
  createStore,
  follow,
  initialState,
  watch,
  type PreviewMode as StorePreviewMode,
  type StudioState,
} from '../store.js';
import { asked, flush, plan, reply, setup } from './draft-controller.fakes.js';
import { DEBOUNCE_MS } from './draft-pipeline.js';
import { REVISE_DELAY_MS } from './draft-timing.js';
import type { PreviewMode, PreviewState } from './preview-state.js';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('store types', () => {
  it('the store uses the preview-state types', () => {
    expectTypeOf<StudioState['draft']>().toEqualTypeOf<PreviewState>();
    expectTypeOf<StorePreviewMode>().toEqualTypeOf<PreviewMode>();
    expect(initialState.draft).toEqual({ status: 'off' });
  });
});

describe('follow (nested store.set guard)', () => {
  it('runs once where watch runs twice for a set made inside another listener', () => {
    const store = createStore();
    store.subscribe((s) => {
      if (s.render.status === 'done' && s.previewMode !== 'final')
        store.set({ previewMode: 'final' });
    });
    const watched: string[] = [];
    const followed: string[] = [];
    watch(
      store,
      (s) => s.previewMode,
      (mode) => watched.push(mode),
    );
    follow(
      store,
      (s) => [s.previewMode],
      () => followed.push(store.get().previewMode),
    );
    store.set({ render: { ...initialState.render, status: 'done' } });
    expect(watched).toEqual(['draft', 'final', 'final']);
    expect(followed).toEqual(['final']);
  });
});

describe('draft controller: start and edits', () => {
  it('a Studio opened with a plan leaves off at once and drafts the playhead window', async () => {
    const { store, draft, sources, media } = setup();
    expect(store.get().draft.status).toBe('drafting');
    expect(asked(draft)).toEqual(['p1@0']);
    await flush();
    expect(asked(draft)).toEqual(['p1@0', 'p1@6000']);
    expect(store.get().draft).toEqual({ status: 'ready' });
    expect(sources.map((s) => s.source?.url)).toEqual(['blob:draft-0']);
    expect(sources[0]?.source?.aspect).toBe('9:16');
    expect(sources[0]?.source?.segments).toHaveLength(3);
    expect(media.log).toEqual(['media 6.95', 'audio 0.02', 'window 0', 'window 6.006']);
  });

  it('the draft source keeps the playhead (swapSource seeks after metadata)', async () => {
    const { sources, seeks, fire } = setup();
    await flush();
    expect(sources[0]?.autoplay).toBe(false);
    expect(seeks).toEqual([]);
    fire('loadedmetadata');
    expect(seeks).toEqual([1000]);
  });

  it('a revise answer (a new planId) drafts without the quiet time; a burst asks once (QA NEW-4)', async () => {
    const { store, draft } = setup();
    await flush();
    draft.mockClear();
    store.set({ planId: 'p2', plan: { ...plan } });
    await vi.advanceTimersByTimeAsync(REVISE_DELAY_MS - 10);
    store.set({ planId: 'p3', plan: { ...plan } });
    expect(store.get().draft).toEqual({ status: 'stale', message: 'Updating preview…' });
    await vi.advanceTimersByTimeAsync(REVISE_DELAY_MS - 1);
    expect(draft).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(asked(draft)).toEqual(['p3@0', 'p3@6000']);
  });

  it(`other edits (render options) still wait for ${String(DEBOUNCE_MS)} ms of quiet`, async () => {
    const { store, draft } = setup();
    await flush();
    draft.mockClear();
    store.set({ renderOptions: { emojis: 'off' } });
    await vi.advanceTimersByTimeAsync(500);
    store.set({ renderOptions: { emojis: 'auto' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1);
    expect(draft).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(draft).toHaveBeenCalled();
  });

  it('a new plan keeps only the playhead window and sends a new audio master', async () => {
    const { store, media } = setup();
    await flush();
    media.log.length = 0;
    store.set({ planId: 'p2', plan: { ...plan } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    await flush();
    expect(media.log).toEqual(['remove 6-Infinity', 'audio 0.02', 'window 0', 'window 6.006']);
    expect(media.feed.appendAudio).toHaveBeenCalledTimes(2);
    expect(media.create).toHaveBeenCalledTimes(1);
  });

  it('a seek during the quiet time after an edit waits for it', async () => {
    const { store, draft, fire, at } = setup();
    await flush();
    draft.mockClear();
    store.set({ planId: 'p2', plan: { ...plan } });
    at.sourceMs = 8100;
    fire('seeking');
    expect(draft).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(asked(draft)[0]).toBe('p2@6000');
  });

  it('a plan error blocks drafting until it is fixed', async () => {
    const error = { severity: 'error', code: 'X', path: '', message: 'Word 9 is cut' } as const;
    const { store, draft } = setup();
    await flush();
    draft.mockClear();
    store.set({ planId: 'p2', plan: { ...plan }, issues: [error] });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(store.get().draft).toEqual({ status: 'blocked', error: 'Word 9 is cut' });
    expect(draft).not.toHaveBeenCalled();
    store.set({ planId: 'p3', issues: [] });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(asked(draft)).toEqual(['p3@0', 'p3@6000']);
  });

  it('cached windows are not asked again as the playhead moves inside them', async () => {
    const { draft, tick, fire, at } = setup();
    await flush();
    draft.mockClear();
    at.sourceMs = 2000;
    for (let i = 0; i < 5; i += 1) tick();
    fire('seeking');
    await flush();
    expect(draft).not.toHaveBeenCalled();
  });

  it('a failed window is not asked again on every tick', async () => {
    const failing = (a: DraftAsk): Promise<DraftReply> =>
      Promise.resolve(
        a.startMs === 0 ? { ok: false, error: { code: 'X', message: 'broken' } } : reply(a),
      );
    const { store, draft, tick, fire } = setup({ draft: failing });
    await flush();
    expect(store.get().draft).toEqual({ status: 'failed', error: 'broken' });
    for (let i = 0; i < 5; i += 1) tick();
    fire('seeking');
    await flush();
    expect(asked(draft)).toEqual(['p1@0', 'p1@6000']);
  });

  it('Final mode closes the draft media; back to Draft replays the cache at once', async () => {
    const { store, draft, media, sources } = setup();
    await flush();
    store.set({ previewMode: 'final' });
    expect(media.closed).toEqual(['blob:draft-0']);
    expect(store.get().draft).toEqual({ status: 'off' });
    store.set({ previewMode: 'draft' });
    await flush();
    expect(store.get().draft).toEqual({ status: 'ready' });
    expect(sources.at(-1)?.source?.url).toBe('blob:draft-1');
    expect(draft).toHaveBeenCalledTimes(2);
  });
});

describe('draft controller: unavailable', () => {
  it('a 501 (old MCP) switches the draft off and keeps it off', async () => {
    const { store, draft } = setup({
      draft: () => Promise.reject(new Error('DRAFT_UNAVAILABLE')),
    });
    await flush();
    const off = { status: 'failed', error: 'Draft preview unavailable' };
    expect(store.get().draft).toEqual(off);
    store.set({ planId: 'p2', plan: { ...plan } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(store.get().draft).toEqual(off);
    store.set({ previewMode: 'raw' });
    store.set({ previewMode: 'draft' });
    await flush();
    expect(store.get().draft).toEqual(off);
    expect(draft).toHaveBeenCalledTimes(1);
  });

  it('a browser without Media Source Extensions shows the draft as unavailable', async () => {
    const { store } = setup({ noMse: true });
    await flush();
    expect(store.get().draft).toEqual({ status: 'failed', error: 'Draft preview unavailable' });
  });
});
