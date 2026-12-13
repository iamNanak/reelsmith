import { AnalysisSchema, parseEditPlan, type Analysis } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import analysisJson from '../../../docs/examples/billboard-analysis.json';
import planJson from '../../../docs/examples/billboard-plan.json';
import type { RenderOutput } from './api.js';
import type { Player, PlayerSource } from './player/player.js';
import type { RenderProgressView } from './player/render-progress.js';
import { sourceToOutput } from './player/time-map.js';
import { syncPlayer } from './player-sync.js';
import { createStore, initialState, type StudioState } from './store.js';

const analysis = { media: { path: '/clip.mp4', fps: 30 } } as unknown as Analysis;
const output = { canvas: '9:16', outputPath: '/out/reel.mp4' } as unknown as RenderOutput;

/** A player whose seekSource maps source → output through the current source's segments. */
function fakePlayer(at: { sourceMs: number; paused?: boolean } = { sourceMs: 0 }) {
  const sources: { source: PlayerSource | undefined; autoplay: boolean }[] = [];
  const badges: (string | undefined)[] = [];
  const seeks: { sourceMs: number; outputMs: number }[] = [];
  const events: string[] = [];
  const video = Object.assign(new EventTarget(), {
    currentSrc: '',
    readyState: 0,
    paused: at.paused ?? true,
    play: () => {
      events.push('play');
      return Promise.resolve();
    },
  });
  const player = {
    video,
    setSource: (source: PlayerSource | undefined, autoplay = false) => {
      events.push('source');
      sources.push({ source, autoplay });
    },
    setFps: () => undefined,
    setBadge: (text: string | undefined) => badges.push(text),
    sourceMs: () => at.sourceMs,
    seekSource: (ms: number) => {
      const segments = sources.at(-1)?.source?.segments;
      events.push('seek');
      seeks.push({ sourceMs: ms, outputMs: segments ? sourceToOutput(segments, ms) : ms });
    },
  } as unknown as Player;
  return { player, sources, badges, seeks, events, video };
}

const progress = {
  start: () => undefined,
  update: () => undefined,
  end: () => undefined,
} as unknown as RenderProgressView;

function setup(patch: Partial<StudioState>, at?: Parameters<typeof fakePlayer>[0]) {
  const store = createStore({ ...initialState, ...patch });
  const fake = fakePlayer(at);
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

  it('final with no render yet shows nothing, so the "Render to see the reel" hint shows', () => {
    const { store, sources } = setup({ previewMode: 'raw' });
    store.set({ analysis });
    store.set({ previewMode: 'final' });
    expect(sources.map((x) => x.source)).toEqual([
      { path: '/clip.mp4', aspect: 'source' },
      undefined,
    ]);
  });

  it('a finished render switches to Final and plays it once it loads', () => {
    const { store, sources, events, video } = setup({
      previewMode: 'draft',
      draft: { status: 'ready' },
    });
    store.set({ analysis });
    store.set({ render: { status: 'running', outputs: [], warnings: [] } });
    store.set({ render: done });
    expect(store.get().previewMode).toBe('final');
    expect(sources).toEqual([
      { source: { path: '/out/reel.mp4', aspect: '9:16' }, autoplay: false },
    ]);
    video.dispatchEvent(new Event('loadedmetadata'));
    expect(events).toEqual(['source', 'play']);
  });

  it('the badge shows the draft status only in Draft mode', () => {
    const { store, badges } = setup({ previewMode: 'draft' });
    store.set({ draft: { status: 'starved', message: 'Drafting…' } });
    store.set({ previewMode: 'final' });
    expect(badges).toEqual([undefined, 'Drafting…', undefined]);
  });
});

describe('switching modes keeps the place', () => {
  const realAnalysis = AnalysisSchema.parse(analysisJson);
  const parsed = parseEditPlan(planJson);
  if (!parsed.ok) throw new Error('example plan must parse');
  const rendered = { ...done, plan: parsed.value };

  it('Raw at 3.5 s → Final seeks to the cut-mapped output time once the file loads', () => {
    const { store, seeks, video } = setup(
      { previewMode: 'raw', render: rendered },
      { sourceMs: 3500 },
    );
    store.set({ analysis: realAnalysis });
    store.set({ previewMode: 'final' });
    expect(seeks).toEqual([]); // nothing to seek until the new file has metadata
    video.dispatchEvent(new Event('loadedmetadata'));
    // The plan cuts 2.9 s … 3.45 s of source, so 3.5 s of source is 2.95 s of output.
    expect(seeks).toEqual([{ sourceMs: 3500, outputMs: 2950 }]);
    video.dispatchEvent(new Event('loadedmetadata'));
    expect(seeks).toHaveLength(1);
  });

  it('a playing video keeps playing, from the new place: seek first, then play', () => {
    const { store, events, video } = setup(
      { previewMode: 'raw', render: rendered },
      { sourceMs: 3500, paused: false },
    );
    store.set({ analysis: realAnalysis });
    video.dispatchEvent(new Event('loadedmetadata'));
    events.length = 0;
    store.set({ previewMode: 'final' });
    expect(events).toEqual(['source']);
    video.dispatchEvent(new Event('loadedmetadata'));
    expect(events).toEqual(['source', 'seek', 'play']);
  });

  it('a source that fails to load drops the pending seek', () => {
    const { store, events, video } = setup(
      { previewMode: 'raw', render: rendered },
      { sourceMs: 3500, paused: false },
    );
    store.set({ analysis: realAnalysis });
    video.dispatchEvent(new Event('error'));
    video.dispatchEvent(new Event('loadedmetadata'));
    expect(events).toEqual(['source']);
  });
});
