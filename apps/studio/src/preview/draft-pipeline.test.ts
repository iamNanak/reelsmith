import { describe, expect, it, vi } from 'vitest';
import type { DraftAsk, DraftReply } from '../api.js';
import { createDraftPipeline, type PipelineAsk, type PipelineDeps } from './draft-pipeline.js';
import { realReply } from './draft-replies.fakes.js';

const ask: PipelineAsk = { planId: 'p1', canvas: '9:16', options: {}, durationMs: 30_000 };

function reply(a: DraftAsk, patch: Partial<DraftReply> = {}): DraftReply {
  return realReply(a, {
    videoPath: `/work/${a.planId}-${String(a.startMs)}.mp4`,
    audioPath: `/work/${a.planId}-audio.m4a`,
    audioPrimingSec: 0.023,
    ...patch,
  });
}

function setup(draft?: PipelineDeps['draft']) {
  const deps = {
    draft: vi.fn(draft ?? ((a: DraftAsk) => Promise.resolve(reply(a)))),
    bytes: vi.fn((path: string) => Promise.resolve(new TextEncoder().encode(path).buffer)),
    onWindow: vi.fn(),
    onAudio: vi.fn(),
    onFailed: vi.fn(),
    onUnavailable: vi.fn(),
  };
  const pipeline = createDraftPipeline(deps);
  return { deps, pipeline };
}

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise<void>((done) => setTimeout(done, 0));
};

describe('draft pipeline', () => {
  it('asks render_draft for each wanted window with the plan options', async () => {
    const { deps, pipeline } = setup();
    pipeline.ask(ask, [2]);
    await settle();
    expect(deps.draft).toHaveBeenCalledWith(
      {
        planId: 'p1',
        startMs: 12000,
        endMs: 18000,
        canvas: '9:16',
        scale: 0.5,
        stride: 'auto',
        audio: true,
        options: {},
      },
      expect.any(AbortSignal),
    );
    expect(deps.bytes).toHaveBeenCalledWith('/work/p1-12000.mp4', expect.any(AbortSignal));
    // The engine's first frame of window 2 is full-rate frame 360 at 12.012 s (14.985 fps file).
    expect(deps.onWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        window: 2,
        startSec: 12.012,
        fps: 15000 / 1001,
        mime: 'video/mp4; codecs="avc1.42E01E"',
      }),
    );
  });

  it('a reply that does not fit its window fails, is not fetched and is not cached', async () => {
    const { deps, pipeline } = setup((a) => Promise.resolve(reply(a, { startMs: a.startMs * 2 })));
    pipeline.ask(ask, [2]);
    await settle();
    expect(deps.bytes).not.toHaveBeenCalled();
    expect(deps.onWindow).not.toHaveBeenCalled();
    expect(deps.onFailed).toHaveBeenCalledWith(expect.stringContaining('did not line up'), 2);
    pipeline.retry();
    pipeline.ask(ask, [2]);
    await settle();
    expect(deps.draft).toHaveBeenCalledTimes(2);
  });

  it('a rejected window is held back across focus changes, until Retry or another plan', async () => {
    const { deps, pipeline } = setup();
    pipeline.ask(ask, [0]);
    await settle();
    const key = (deps.onWindow.mock.calls[0]?.[0] as { key: string }).key;
    pipeline.reject(key, 0, 'did not line up');
    expect(deps.onFailed).toHaveBeenLastCalledWith('did not line up', 0);
    pipeline.ask(ask, [1, 0], { playhead: 1 });
    await settle();
    pipeline.ask(ask, [0], { playhead: 0 });
    await settle();
    expect(deps.onWindow).toHaveBeenCalledTimes(2); // window 1 only, never window 0 again
    expect(deps.draft).toHaveBeenCalledTimes(2);
    expect(deps.onFailed).toHaveBeenCalledTimes(2); // reported again at the playhead
    pipeline.retry();
    pipeline.ask(ask, [0], { playhead: 0 });
    await settle();
    expect(deps.draft).toHaveBeenCalledTimes(3); // dropped from the cache: asked afresh
    pipeline.reject(key, 0, 'again');
    pipeline.ask({ ...ask, planId: 'p2' }, [0], { playhead: 0 });
    pipeline.ask(ask, [0], { playhead: 0 });
    await settle();
    expect(deps.draft).toHaveBeenCalledTimes(5);
  });

  it('reports a held failure for a window named in report, not only the playhead', async () => {
    const { deps, pipeline } = setup(() => Promise.resolve({ ok: false, error: 'boom' }));
    pipeline.ask(ask, [0, 1], { playhead: 0 });
    await settle();
    deps.onFailed.mockClear();
    pipeline.ask(ask, [1], { playhead: 0 });
    expect(deps.onFailed).not.toHaveBeenCalled();
    pipeline.ask(ask, [1], { playhead: 0, report: [0, 1] });
    expect(deps.onFailed).toHaveBeenCalledWith(expect.any(String), 1);
    expect(deps.draft).toHaveBeenCalledTimes(2);
  });

  it('the last window is cut short at the end of the reel', async () => {
    const { deps, pipeline } = setup();
    pipeline.ask({ ...ask, durationMs: 14_500 }, [2]);
    await settle();
    expect(deps.draft.mock.calls[0]?.[0]).toMatchObject({ startMs: 12000, endMs: 14500 });
  });

  it('a cached window is delivered without a request', async () => {
    const { deps, pipeline } = setup();
    pipeline.ask(ask, [0]);
    await settle();
    pipeline.ask(ask, [0]);
    await settle();
    expect(deps.draft).toHaveBeenCalledTimes(1);
    expect(deps.onWindow).toHaveBeenCalledTimes(2);
  });

  it('the audio master is fetched once per audioPath', async () => {
    const { deps, pipeline } = setup();
    pipeline.ask(ask, [0, 1]);
    await settle();
    const audioFetches = deps.bytes.mock.calls.filter(([path]) => path.endsWith('.m4a'));
    expect(audioFetches).toHaveLength(1);
    expect(deps.onAudio).toHaveBeenCalledTimes(1);
    expect(deps.onAudio).toHaveBeenCalledWith(
      expect.objectContaining({
        key: '/work/p1-audio.m4a',
        mime: 'audio/mp4; codecs="mp4a.40.2"',
        primingSec: 0.023,
      }),
    );
    expect(deps.onWindow).toHaveBeenCalledTimes(2);
  });

  it('a new audioPath (a longer or edited reel) sends a new master', async () => {
    const { deps, pipeline } = setup();
    pipeline.ask(ask, [0]);
    await settle();
    pipeline.ask({ ...ask, planId: 'p2', durationMs: 40_000 }, [0]);
    await settle();
    expect(deps.onAudio.mock.calls.map(([a]) => (a as { key: string }).key)).toEqual([
      '/work/p1-audio.m4a',
      '/work/p2-audio.m4a',
    ]);
  });

  it('the audio arrives before the window that brought it', async () => {
    const order: string[] = [];
    const { deps, pipeline } = setup();
    deps.onAudio.mockImplementation(() => order.push('audio'));
    deps.onWindow.mockImplementation(() => order.push('window'));
    pipeline.ask(ask, [0]);
    await settle();
    expect(order).toEqual(['audio', 'window']);
  });

  it('DRAFT_UNAVAILABLE calls onUnavailable', async () => {
    const { deps, pipeline } = setup(() => Promise.reject(new Error('DRAFT_UNAVAILABLE')));
    pipeline.ask(ask, [0, 1]);
    await settle();
    expect(deps.onUnavailable).toHaveBeenCalledTimes(1);
    expect(deps.onFailed).not.toHaveBeenCalled();
    pipeline.ask(ask, [3]);
    await settle();
    expect(deps.draft).toHaveBeenCalledTimes(1);
  });

  it('a tool-level DRAFT_UNAVAILABLE (old engine) also switches drafts off', async () => {
    const { deps, pipeline } = setup(() =>
      Promise.resolve({ ok: false, error: { code: 'DRAFT_UNAVAILABLE', message: 'no' } }),
    );
    pipeline.ask(ask, [0]);
    await settle();
    expect(deps.onUnavailable).toHaveBeenCalledTimes(1);
  });

  it('ASSET_NOT_INSTALLED becomes the install hint', async () => {
    const { deps, pipeline } = setup(() =>
      Promise.resolve({ ok: false, error: { code: 'ASSET_NOT_INSTALLED', message: 'x' } }),
    );
    pipeline.ask(ask, [0]);
    await settle();
    expect(deps.onFailed).toHaveBeenCalledWith('Install the track in Music & SFX', 0);
    expect(deps.draft).toHaveBeenCalledTimes(1);
  });

  it('an unknown music track asks for another track', async () => {
    const { deps, pipeline } = setup(() =>
      Promise.resolve({ ok: false, error: { code: 'MUSIC_TRACK_NOT_FOUND', message: 'x' } }),
    );
    pipeline.ask(ask, [1]);
    await settle();
    expect(deps.onFailed).toHaveBeenCalledWith('Pick another track in Music & SFX', 1);
  });

  it('retry asks a held-back failed window again', async () => {
    const { deps, pipeline } = setup(() =>
      Promise.resolve({ ok: false, error: { code: 'X', message: 'broken' } }),
    );
    pipeline.ask(ask, [0]);
    await settle();
    pipeline.retry();
    pipeline.ask(ask, [0]);
    await settle();
    expect(deps.draft).toHaveBeenCalledTimes(2);
  });

  it('other engine errors show their message', async () => {
    const { deps, pipeline } = setup(() =>
      Promise.resolve({ ok: false, error: { code: 'X', message: 'Plan not found' } }),
    );
    pipeline.ask(ask, [0]);
    await settle();
    expect(deps.onFailed).toHaveBeenCalledWith('Plan not found', 0);
  });

  it('a failed window is not asked again until the playhead window or plan changes', async () => {
    const { deps, pipeline } = setup(() =>
      Promise.resolve({ ok: false, error: { code: 'X', message: 'broken' } }),
    );
    pipeline.ask(ask, [0]);
    await settle();
    pipeline.ask(ask, [0]);
    pipeline.ask(ask, [0]);
    await settle();
    expect(deps.draft).toHaveBeenCalledTimes(1);
    pipeline.ask(ask, [1]);
    await settle();
    pipeline.ask(ask, [0]);
    await settle();
    expect(deps.draft.mock.calls.map(([a]) => a.startMs)).toEqual([0, 6000, 0]);
  });

  it('a window that failed ahead is asked again once the playhead reaches it', async () => {
    const { deps, pipeline } = setup((a) =>
      Promise.resolve(
        a.startMs === 6000 ? { ok: false, error: { code: 'X', message: 'broken' } } : reply(a),
      ),
    );
    pipeline.ask(ask, [0, 1], { playhead: 0 });
    await settle();
    pipeline.ask(ask, [1], { playhead: 0 }); // play: only window 1 is missing, the playhead is still in 0
    await settle();
    expect(deps.draft.mock.calls.map(([a]) => a.startMs)).toEqual([0, 6000]);
    pipeline.ask(ask, [1], { playhead: 1 }); // the playhead crosses into window 1
    await settle();
    expect(deps.draft.mock.calls.map(([a]) => a.startMs)).toEqual([0, 6000, 6000]);
    expect(deps.onFailed).toHaveBeenLastCalledWith('broken', 1);
  });

  it('a held-back playhead window reports its failure again, without a request', async () => {
    const { deps, pipeline } = setup(() =>
      Promise.resolve({ ok: false, error: { code: 'X', message: 'broken' } }),
    );
    pipeline.ask(ask, [0], { playhead: 0 });
    await settle();
    pipeline.ask(ask, [0], { playhead: 0 });
    await settle();
    expect(deps.draft).toHaveBeenCalledTimes(1);
    expect(deps.onFailed.mock.calls).toEqual([
      ['broken', 0],
      ['broken', 0],
    ]);
  });

  it('a network failure is retried once, then reported', async () => {
    const { deps, pipeline } = setup(() => Promise.reject(new Error('Failed to fetch')));
    pipeline.ask(ask, [0]);
    await settle();
    expect(deps.draft).toHaveBeenCalledTimes(2);
    expect(deps.onFailed).toHaveBeenCalledWith('Failed to fetch', 0);
  });

  it('stop aborts the running request and drops its answer', async () => {
    let signal: AbortSignal | undefined;
    const { deps, pipeline } = setup((a, s) => {
      signal = s;
      return Promise.resolve(reply(a));
    });
    pipeline.ask(ask, [0]);
    pipeline.stop();
    await settle();
    expect(signal?.aborted).toBe(true);
    expect(deps.onWindow).not.toHaveBeenCalled();
  });
});
