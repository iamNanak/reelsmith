import type { Analysis } from '@reelsmith/schema';
import { describe, expect, it, vi } from 'vitest';
import {
  backToStart,
  LONG_SOURCE_MS,
  needsPicking,
  pickHost,
  sourceSummary,
} from './pick-model.js';
import { createStore } from './store.js';

const of = (durationMs: number, path = '/Users/me/Movies/sources/My talk.mp4') =>
  ({ media: { path, durationMs } }) as unknown as Analysis;

describe('needsPicking', () => {
  it('is true only past 180 s (analyze MAX_CLIP_MS)', () => {
    expect(LONG_SOURCE_MS).toBe(180_000);
    expect(needsPicking(of(180_000))).toBe(false);
    expect(needsPicking(of(180_001))).toBe(true);
    expect(needsPicking(of(30_000))).toBe(false);
  });
});

describe('sourceSummary', () => {
  it('names the file and its length in minutes and seconds', () => {
    expect(sourceSummary(of(42 * 60_000 + 7_400))).toBe('My talk.mp4 · 42:07');
  });

  it('shows hours for very long sources', () => {
    expect(sourceSummary(of(3_600_000 + 65_000, '/a/b.webm'))).toBe('b.webm · 1:01:05');
  });
});

describe('sourceSummary with a title', () => {
  it('prefers the video title over the file name', () => {
    expect(sourceSummary(of(125_000, '/s/youtube/abc123.mp4'), 'How we ship')).toBe(
      'How we ship · 2:05',
    );
  });
});

describe('pickHost', () => {
  function picking() {
    const store = createStore();
    store.set({ phase: 'picking', analysis: of(600_000), sourceTitle: 'T' });
    const after = vi.fn();
    const host = pickHost(store, { startRender: vi.fn(), afterOpen: after });
    return { store, after, host };
  }

  it('opens the editor once a picked clip is the plan', () => {
    const { store, after, host } = picking();
    expect(host.canOpen()).toBe(true);
    expect(host.opened()).toBe(true);
    expect(store.get().phase).toBe('ready');
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('after Back, a clip_to_plan that finishes late neither applies nor opens the editor', () => {
    const { store, after, host } = picking();
    backToStart(store);
    expect(store.get()).toMatchObject({
      phase: 'empty',
      analysis: undefined,
      sourceTitle: undefined,
    });
    expect(host.canOpen()).toBe(false);
    expect(host.opened()).toBe(false);
    expect(store.get().phase).toBe('empty');
    expect(after).not.toHaveBeenCalled();
  });
});
