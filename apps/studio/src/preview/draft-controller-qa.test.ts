// The QA bugs of 2026-12-11, played against the real engine's replies (29.97 fps, stride 2) and a
// fake MediaSource that merges and trims ranges like a browser: C1 (windows at twice their
// time, then an endless re-append and request storm) and H2 (a silent freeze at the next window).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftAsk, DraftReply } from '../api.js';
import { timelineOf } from '../plan-model.js';
import { outputToSource } from '../player/time-map.js';
import { analysis, asked, flush, plan, reply, setup } from './draft-controller.fakes.js';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const segments = timelineOf(plan, analysis)?.segments ?? [];
/** The source time the player shows at `outputMs` of the 6.95 s reel. */
const sourceAt = (outputMs: number) => outputToSource(segments, outputMs);

const appendsOf = (media: { log: string[] }) => media.log.filter((l) => l.startsWith('window'));

/** render_draft: window 1 fails ('broken'), or is held until `release()`. */
function windowOne(mode: 'fail' | 'hold') {
  let release: () => void = () => undefined;
  const draft = (a: DraftAsk): Promise<DraftReply> => {
    if (a.startMs === 0) return Promise.resolve(reply(a));
    if (mode === 'fail')
      return Promise.resolve({ ok: false, error: { code: 'X', message: 'broken' } });
    return new Promise((done) => {
      release = () => {
        done(reply(a));
      };
    });
  };
  return {
    draft,
    release: () => {
      release();
    },
  };
}

describe('QA C1: windows land at their own time and play straight through', () => {
  it('windows 0 and 1 join into one buffered range from 0 to the reel end', async () => {
    const { ranges, media } = setup();
    await flush();
    expect(appendsOf(media)).toEqual(['window 0', 'window 6.006']);
    expect(ranges).toEqual([[0, 6.95]]);
  });

  it('a window the browser puts in the wrong place fails once: no re-append, no request storm', async () => {
    const { store, media, draft, video, fire } = setup();
    media.feed.appendWindow.mockImplementationOnce(() => Promise.resolve()); // lands nowhere
    await flush();
    expect(store.get().draft).toMatchObject({ status: 'failed' });
    expect(String(store.get().draft.error)).toContain('did not line up');
    const requests = draft.mock.calls.length;
    video.paused = false;
    for (let i = 0; i < 25; i += 1) {
      fire('waiting');
      fire('play');
    }
    await flush();
    const zero = media.feed.appendWindow.mock.calls.filter(([w]) => w.startSec === 0);
    expect(zero).toHaveLength(1);
    expect(draft.mock.calls.length).toBe(requests);
  });

  it('twenty fast seeks while a window is appending append it once', async () => {
    let finish: () => void = () => undefined;
    const { media, fire, at } = setup();
    media.feed.appendWindow.mockImplementationOnce(
      (w: { startSec: number }) =>
        new Promise<void>((done) => {
          finish = () => {
            media.log.push(`window ${String(w.startSec)}`);
            done();
          };
        }),
    );
    await flush();
    for (let i = 0; i < 20; i += 1) {
      at.sourceMs = 1000 + i;
      fire('seeking');
    }
    await flush();
    finish();
    await flush();
    expect(appendsOf(media).filter((l) => l === 'window 0')).toHaveLength(1);
  });
});

describe('QA H2: a stall at the next window is never a silent freeze', () => {
  it.each([5400, 5990])(
    'stalled at %i ms with window 1 failed: the error and Retry show',
    async (ms) => {
      const { store, video, at, fire, actions } = setup({ draft: windowOne('fail').draft });
      video.paused = false;
      fire('play');
      await flush();
      at.sourceMs = sourceAt(ms);
      fire('waiting');
      await flush();
      expect(store.get().draft).toEqual({ status: 'failed', error: 'broken' });
      expect(actions.at(-1)?.label).toBe('Retry');
    },
  );

  it('stalled while window 1 drafts: "Drafting…", then it lands and playback resumes', async () => {
    const held = windowOne('hold');
    const { store, video, at, fire } = setup({ draft: held.draft });
    video.paused = false;
    fire('play');
    await flush();
    at.sourceMs = sourceAt(5990);
    fire('waiting');
    expect(store.get().draft).toEqual({ status: 'starved', message: 'Drafting…' });
    expect(video.pause).toHaveBeenCalled();
    held.release();
    await flush();
    expect(store.get().draft).toEqual({ status: 'ready' });
    expect(video.play).toHaveBeenCalled();
  });

  it('a seek back while starved forgets the stall: a later failure ahead stays quiet', async () => {
    const held = windowOne('hold');
    const { store, video, at, fire, draft } = setup({ draft: held.draft });
    video.paused = false;
    fire('play');
    await flush();
    at.sourceMs = sourceAt(5990);
    fire('waiting');
    at.sourceMs = sourceAt(1000);
    fire('seeking');
    await flush();
    expect(store.get().draft.status).not.toBe('failed');
    expect(asked(draft)[0]).toBe('p1@0');
  });

  it('a stall far from the window end, window 0 held, is not a draft stall', async () => {
    const { store, video, at, fire } = setup({ draft: windowOne('hold').draft });
    video.paused = false;
    fire('play');
    await flush();
    at.sourceMs = sourceAt(2000);
    fire('waiting');
    expect(store.get().draft.status).not.toBe('starved');
    expect(video.pause).not.toHaveBeenCalled();
  });

  it('paused near the edge: waiting changes nothing', async () => {
    const { store, at, fire } = setup({ draft: windowOne('fail').draft });
    await flush();
    const before = store.get().draft;
    at.sourceMs = sourceAt(5990);
    fire('waiting');
    await flush();
    expect(store.get().draft).toEqual(before);
  });
});
