// The draft controller while the video plays, stalls, or the Studio pauses drafting.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftAsk, DraftReply } from '../api.js';
import { analysis, asked, flush, plan, reply, setup } from './draft-controller.fakes.js';
import { DEBOUNCE_MS } from './draft-pipeline.js';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** render_draft that answers window 0 at once and holds window 1 until `release`. */
function holdSecondWindow() {
  let release: () => void = () => undefined;
  const draft = (a: DraftAsk): Promise<DraftReply> =>
    a.startMs === 0
      ? Promise.resolve(reply(a))
      : new Promise((done) => {
          release = () => {
            done(reply(a));
          };
        });
  return {
    draft,
    release: () => {
      release();
    },
  };
}

describe('draft controller: playback', () => {
  it('waiting while playing with the playhead window missing starves, then resumes', async () => {
    const held = holdSecondWindow();
    const { store, video, at, fire } = setup({ draft: held.draft });
    await flush();
    at.sourceMs = 8100; // output 6.05 s: window 1
    video.currentTime = 6.05;
    video.paused = false;
    fire('waiting');
    expect(store.get().draft).toEqual({ status: 'starved', message: 'Drafting…' });
    expect(video.pause).toHaveBeenCalled();
    held.release();
    await flush();
    expect(store.get().draft).toEqual({ status: 'ready' });
    expect(video.play).toHaveBeenCalled();
  });

  it('calls ensureAudio on waiting and on seeking', async () => {
    const { video, fire, media } = setup();
    await flush();
    video.currentTime = 2.5;
    fire('seeking');
    video.paused = false;
    fire('waiting');
    await flush();
    expect(media.ensured).toEqual([2.5, 2.5]);
  });

  it('the end of the reel never shows Drafting…', async () => {
    const held = holdSecondWindow();
    const { store, video, at, fire } = setup({ draft: held.draft });
    await flush();
    for (const sourceMs of [9000, 8990]) {
      at.sourceMs = sourceMs; // output 6.95 s (the end) and 6.94 s (within a frame)
      video.currentTime = (sourceMs - 2050) / 1000;
      video.paused = false;
      fire('waiting');
      expect(store.get().draft.status).not.toBe('starved');
      expect(video.pause).not.toHaveBeenCalled();
    }
  });

  it('playing into a new window re-focuses: its draft goes first, the old one is dropped', async () => {
    const signals: AbortSignal[] = [];
    const hang = (_a: DraftAsk, signal?: AbortSignal) => {
      if (signal !== undefined) signals.push(signal);
      return new Promise<DraftReply>(() => undefined);
    };
    const { draft, at, tick, video } = setup({ draft: hang });
    await flush();
    video.paused = false;
    at.sourceMs = 8100; // window 1
    tick();
    tick();
    await flush();
    expect(asked(draft)).toEqual(['p1@0', 'p1@6000']);
    expect(signals.map((x) => x.aborted)).toEqual([true, false]);
  });
});

describe('draft controller: pauses', () => {
  it('a render pauses drafting and its end resumes it', async () => {
    const { store, draft } = setup();
    await flush();
    draft.mockClear();
    store.set({ render: { ...store.get().render, status: 'running' } });
    expect(store.get().draft.status).toBe('suspended');
    store.set({ planId: 'p2', plan: { ...plan } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(draft).not.toHaveBeenCalled();
    store.set({ render: { ...store.get().render, status: 'done' } });
    expect(asked(draft)).toEqual(['p2@0']);
  });

  it('a render that ends while the tab is hidden does not draft until it is visible', async () => {
    const { store, draft, page } = setup();
    await flush();
    draft.mockClear();
    store.set({ render: { ...store.get().render, status: 'running' } });
    page.set(true);
    store.set({ planId: 'p2', plan: { ...plan } });
    store.set({ render: { ...store.get().render, status: 'done' } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(store.get().draft.status).toBe('suspended');
    expect(draft).not.toHaveBeenCalled();
    page.set(false);
    expect(asked(draft)).toEqual(['p2@0']);
  });

  it('stop ends drafting and closes the media', async () => {
    const { store, draft, controller, media } = setup();
    await flush();
    controller.stop();
    draft.mockClear();
    store.set({ planId: 'p2', plan: { ...plan } });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(draft).not.toHaveBeenCalled();
    expect(media.closed).toEqual(['blob:draft-0']);
  });
});

describe('draft controller: viewer and rate', () => {
  it('a play the viewer makes while starved cancels our resume', async () => {
    const held = holdSecondWindow();
    const { video, at, fire } = setup({ draft: held.draft });
    await flush();
    at.sourceMs = 8100;
    video.paused = false;
    fire('waiting');
    expect(video.pause).toHaveBeenCalledTimes(1);
    void video.play(); // the viewer presses play
    held.release();
    await flush();
    expect(video.play).toHaveBeenCalledTimes(1);
  });

  it('2x playback asks for more windows ahead', async () => {
    const long = { ...analysis, media: { ...analysis.media, durationMs: 30_000 } };
    const { draft, video, fire } = setup({
      patch: { analysis: long, plan: { ...plan, cuts: [] } },
      durationSec: 30,
    });
    await flush();
    expect(asked(draft)).toEqual(['p1@0', 'p1@6000']);
    video.paused = false;
    video.playbackRate = 2;
    fire('ratechange');
    await flush();
    expect(asked(draft)).toEqual(['p1@0', 'p1@6000', 'p1@12000', 'p1@18000', 'p1@24000']);
  });
});
