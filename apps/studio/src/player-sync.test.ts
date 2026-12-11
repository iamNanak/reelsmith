import type { Analysis } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { RenderOutput } from './api.js';
import type { Player, PlayerSource } from './player/player.js';
import type { RenderProgressView } from './player/render-progress.js';
import { syncPlayer } from './player-sync.js';
import { createStore, initialState, type StudioState } from './store.js';

const analysis = { media: { path: '/clip.mp4', fps: 30 } } as unknown as Analysis;
const output = { canvas: '9:16', outputPath: '/out/reel.mp4' } as unknown as RenderOutput;

function fakePlayer() {
  const sources: { source: PlayerSource | undefined; autoplay: boolean }[] = [];
  const badges: (string | undefined)[] = [];
  const player = {
    video: { currentSrc: '', readyState: 0 },
    setSource: (source: PlayerSource | undefined, autoplay = false) =>
      sources.push({ source, autoplay }),
    setFps: () => undefined,
    setBadge: (text: string | undefined) => badges.push(text),
  } as unknown as Player;
  return { player, sources, badges };
}

const progress = {
  start: () => undefined,
  update: () => undefined,
  end: () => undefined,
} as unknown as RenderProgressView;

function setup(patch: Partial<StudioState>) {
  const store = createStore({ ...initialState, ...patch });
  const fake = fakePlayer();
  syncPlayer({ store, player: fake.player, progress });
  return { store, ...fake };
}

const paths = (s: ReturnType<typeof fakePlayer>['sources']) => s.map((x) => x.source?.path);
const done = { status: 'done' as const, outputs: [output], warnings: [] };

describe('syncPlayer by preview mode', () => {
  it('draft with no draft yet (off) shows the clip', () => {
    const { store, sources } = setup({ previewMode: 'draft' });
    store.set({ analysis });
    expect(paths(sources)).toEqual(['/clip.mp4']);
  });

  it('draft that is drafting leaves the source to the draft controller', () => {
    const { store, sources } = setup({ previewMode: 'draft', draft: { status: 'drafting' } });
    store.set({ analysis });
    expect(sources).toEqual([]);
  });

  it('a failed draft falls back to the clip', () => {
    const { store, sources } = setup({ previewMode: 'draft', draft: { status: 'ready' } });
    store.set({ analysis });
    store.set({ draft: { status: 'failed', error: 'Draft preview unavailable' } });
    expect(paths(sources)).toEqual(['/clip.mp4']);
  });

  it('raw shows the clip even with a render; final shows the render', () => {
    const { store, sources } = setup({ previewMode: 'raw', render: done });
    store.set({ analysis });
    store.set({ previewMode: 'final' });
    expect(paths(sources)).toEqual(['/clip.mp4', '/out/reel.mp4']);
  });

  it('a finished render switches to Final and plays it once', () => {
    const { store, sources } = setup({ previewMode: 'draft', draft: { status: 'ready' } });
    store.set({ analysis });
    store.set({ render: { status: 'running', outputs: [], warnings: [] } });
    store.set({ render: done });
    expect(store.get().previewMode).toBe('final');
    expect(sources).toEqual([
      { source: { path: '/out/reel.mp4', aspect: '9:16' }, autoplay: true },
    ]);
  });

  it('the badge shows the draft status only in Draft mode', () => {
    const { store, badges } = setup({ previewMode: 'draft' });
    store.set({ draft: { status: 'starved', message: 'Drafting…' } });
    store.set({ previewMode: 'final' });
    expect(badges).toEqual([undefined, 'Drafting…', undefined]);
  });
});
