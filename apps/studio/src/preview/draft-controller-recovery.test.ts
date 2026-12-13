// The draft controller when answers go stale, windows fail, the browser evicts, or it stops.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetsInfo, DraftAsk, DraftReply } from '../api.js';
import { analysis, asked, flush, plan, reply, setup } from './draft-controller.fakes.js';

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

/** render_draft where window `bad` fails until `fix()` is called. */
function failing(bad: number) {
  const state = { broken: true };
  const draft = (a: DraftAsk): Promise<DraftReply> =>
    Promise.resolve(
      state.broken && a.startMs === bad * 6000
        ? { ok: false, error: { code: 'X', message: 'broken' } }
        : reply(a),
    );
  return { draft, fix: () => (state.broken = false) };
}

const windowsAppended = (media: { log: string[] }) =>
  media.log.filter((line) => line.startsWith('window'));

describe('draft controller: stale answers', () => {
  it('an answer for the old plan that lands during the quiet time is dropped', async () => {
    const held = holdSecondWindow();
    const { store, media } = setup({ draft: held.draft });
    await flush();
    expect(windowsAppended(media)).toEqual(['window 0']);
    store.set({ planId: 'p2', plan: { ...plan } });
    held.release();
    await flush();
    expect(windowsAppended(media)).toEqual(['window 0']);
    expect(store.get().draft).toEqual({ status: 'stale', message: 'Updating preview…' });
  });
});

describe('draft controller: failures', () => {
  it('a failed window ahead is held back; the preview stays ready', async () => {
    const bad = failing(1);
    const { store, draft, tick, at } = setup({ draft: bad.draft });
    await flush();
    expect(store.get().draft).toEqual({ status: 'ready' });
    for (let i = 0; i < 5; i += 1) tick();
    await flush();
    expect(asked(draft)).toEqual(['p1@0', 'p1@6000']);
    at.sourceMs = 8100; // the playhead reaches the failed window: asked again, and now it fails
    tick();
    await flush();
    expect(asked(draft)).toEqual(['p1@0', 'p1@6000', 'p1@6000']);
    expect(store.get().draft).toEqual({ status: 'failed', error: 'broken' });
  });

  it('a failed playhead window offers Retry, which drafts again', async () => {
    const bad = failing(0);
    const { store, draft, actions } = setup({ draft: bad.draft });
    await flush();
    expect(store.get().draft).toEqual({ status: 'failed', error: 'broken' });
    expect(actions.at(-1)?.label).toBe('Retry');
    bad.fix();
    actions.at(-1)?.run();
    await flush();
    expect(asked(draft)).toEqual(['p1@0', 'p1@6000', 'p1@0']);
    expect(store.get().draft).toEqual({ status: 'ready' });
    expect(actions.at(-1)).toBeUndefined();
  });

  it('new assets while failed (a track installed) draft again', async () => {
    const bad = failing(0);
    const { store } = setup({ draft: bad.draft });
    await flush();
    bad.fix();
    store.set({ assets: {} as AssetsInfo });
    await flush();
    expect(store.get().draft).toEqual({ status: 'ready' });
  });

  it('no Retry when drafts are unavailable', async () => {
    const { actions } = setup({ draft: () => Promise.reject(new Error('DRAFT_UNAVAILABLE')) });
    await flush();
    expect(actions.filter((a) => a !== undefined)).toEqual([]);
  });
});

describe('draft controller: a window that failed ahead', () => {
  it('play, then crossing into it, asks again and ends failed with Retry', async () => {
    const bad = failing(1);
    const { store, draft, video, at, tick, fire, actions } = setup({ draft: bad.draft });
    await flush();
    video.paused = false;
    fire('play');
    await flush();
    expect(asked(draft)).toEqual(['p1@0', 'p1@6000']);
    at.sourceMs = 8100; // window 1
    tick();
    await flush();
    expect(asked(draft)).toEqual(['p1@0', 'p1@6000', 'p1@6000']);
    expect(store.get().draft).toEqual({ status: 'failed', error: 'broken' });
    expect(actions.at(-1)?.label).toBe('Retry');
  });

  it('running dry in it is never a silent stall: it ends failed', async () => {
    const bad = failing(1);
    const { store, video, at, fire } = setup({ draft: bad.draft });
    await flush();
    video.paused = false;
    fire('play');
    await flush();
    at.sourceMs = 8100; // no frame tick: the video just stalls in window 1
    fire('waiting');
    await flush();
    expect(store.get().draft).toEqual({ status: 'failed', error: 'broken' });
  });
});

describe('draft controller: an edit during an append', () => {
  it('does not flip stale to ready', async () => {
    let finish: () => void = () => undefined;
    const { store, media } = setup();
    media.feed.appendWindow.mockImplementationOnce(
      () =>
        new Promise<void>((done) => {
          finish = done;
        }),
    );
    await flush();
    store.set({ planId: 'p2', plan: { ...plan } });
    finish();
    await flush();
    expect(store.get().draft).toEqual({ status: 'stale', message: 'Updating preview…' });
  });
});

describe('draft controller: which buffer counts', () => {
  it("judges windows by the video SourceBuffer, not the element's buffered", async () => {
    const { store, video, fire, media } = setup(); // the fake element.buffered is always empty
    await flush();
    video.paused = false;
    fire('waiting');
    expect(store.get().draft).toEqual({ status: 'ready' });
    expect(video.pause).not.toHaveBeenCalled();
    await flush();
    expect(media.ensured).toEqual([1]);
  });
});

describe('draft controller: eviction', () => {
  it('a window the browser evicted is not trusted: waiting starves, re-appends, resumes', async () => {
    const { store, media, ranges, video, fire } = setup();
    await flush();
    ranges.length = 0; // quota eviction, or ManagedMediaSource dropping video
    video.paused = false;
    fire('waiting');
    expect(store.get().draft).toEqual({ status: 'starved', message: 'Drafting…' });
    expect(video.pause).toHaveBeenCalled();
    await flush();
    expect(windowsAppended(media)).toEqual([
      'window 0',
      'window 6.006',
      'window 0',
      'window 6.006',
    ]);
    expect(store.get().draft).toEqual({ status: 'ready' });
    expect(video.play).toHaveBeenCalledTimes(1);
  });
});

describe('draft controller: stop', () => {
  it('"Draft media closed" after stop changes nothing', async () => {
    let reject: (error: Error) => void = () => undefined;
    const { store, media, controller } = setup();
    media.feed.appendWindow.mockImplementationOnce(
      () =>
        new Promise<void>((_done, fail) => {
          reject = fail;
        }),
    );
    await flush();
    const before = store.get().draft;
    controller.stop();
    reject(new Error('Draft media closed'));
    await flush();
    expect(store.get().draft).toEqual(before);
  });
});

describe('draft controller: plan arrives after start', () => {
  it('a plan that arrives later is drafted at once, not after the quiet time', () => {
    const { store, draft } = setup({ patch: { planId: undefined, plan: undefined, analysis } });
    expect(draft).not.toHaveBeenCalled();
    store.set({ planId: 'p1', plan });
    expect(asked(draft)).toEqual(['p1@0']);
  });
});
