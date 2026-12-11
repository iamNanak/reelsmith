import { describe, expect, it, vi } from 'vitest';
import type { DraftAsk, DraftReply } from '../api.js';
import { createDraftPipeline, type PipelineAsk, type PipelineDeps } from './draft-pipeline.js';

const ask: PipelineAsk = { planId: 'p1', canvas: '9:16', options: {}, durationMs: 30_000 };

function reply(a: DraftAsk, patch: Partial<DraftReply> = {}): DraftReply {
  return {
    ok: true,
    videoPath: `/work/${a.planId}-${String(a.startMs)}.mp4`,
    audioPath: `/work/${a.planId}-audio.m4a`,
    audioMime: 'audio/mp4; codecs="mp4a.40.2"',
    audioPrimingSec: 0.023,
    firstFrame: (a.startMs / 1000) * 30,
    frameCount: 180,
    fps: 30,
    startMs: a.startMs,
    endMs: a.endMs,
    mime: 'video/mp4; codecs="avc1.42E01E"',
    cached: false,
    ...patch,
  };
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
    expect(deps.onWindow).toHaveBeenCalledWith(
      expect.objectContaining({ window: 2, startSec: 12, mime: 'video/mp4; codecs="avc1.42E01E"' }),
    );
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
    pipeline.ask(ask, [0, 1], 0);
    await settle();
    pipeline.ask(ask, [1], 0); // play: only window 1 is missing, the playhead is still in 0
    await settle();
    expect(deps.draft.mock.calls.map(([a]) => a.startMs)).toEqual([0, 6000]);
    pipeline.ask(ask, [1], 1); // the playhead crosses into window 1
    await settle();
    expect(deps.draft.mock.calls.map(([a]) => a.startMs)).toEqual([0, 6000, 6000]);
    expect(deps.onFailed).toHaveBeenLastCalledWith('broken', 1);
  });

  it('a held-back playhead window reports its failure again, without a request', async () => {
    const { deps, pipeline } = setup(() =>
      Promise.resolve({ ok: false, error: { code: 'X', message: 'broken' } }),
    );
    pipeline.ask(ask, [0], 0);
    await settle();
    pipeline.ask(ask, [0], 0);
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
