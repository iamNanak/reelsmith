import { engineError, err, ok, type PlanIssue } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  createRealDraftRenderer,
  type DraftEngines,
} from '../../src/adapters/real/real-draft-renderer.adapter.js';
import { exampleAnalysis, examplePlan } from '../fixtures.js';
import { report } from './real-reel-stub.js';

interface Source {
  readonly frameCount: number;
  readonly frameRate: { num: number; den: number };
}

interface Sink {
  readonly mime: string;
  aborted: number;
  abort(): Promise<void>;
}

const WARNING: PlanIssue = { severity: 'warning', code: 'EMOJI_NO_ROOM', path: '', message: 'x' };

function stub(over: Partial<DraftEngines<Source, Sink>> = {}) {
  const seen: { encoder?: unknown; frames?: readonly number[] | undefined; audio?: unknown } = {};
  const removed: string[] = [];
  const sink: Sink = {
    mime: 'video/mp4; codecs="avc1.64002A"',
    aborted: 0,
    abort: () => {
      sink.aborted += 1;
      return Promise.resolve();
    },
  };
  const engines: DraftEngines<Source, Sink> = {
    openSourceFrames: () => ok({ frameCount: 300, frameRate: { num: 30, den: 1 } }),
    openDraftEncoder: (req) => {
      seen.encoder = req;
      return Promise.resolve(ok(sink));
    },
    renderReelAudio: (req) => {
      seen.audio = req;
      const master = { outputPath: req.outPath, mime: 'audio/mp4; codecs="mp4a.40.2"' };
      return Promise.resolve(ok({ ...master, primingSamples: 2112, sampleRate: 48_000 }));
    },
    render: (req) => {
      seen.frames = req.frames?.indices;
      return Promise.resolve(ok({ ...report('/d/w.mp4'), issues: [WARNING] }));
    },
    validateStyleSlots: () => Promise.resolve([]),
    brollSounds: () => Promise.resolve(ok([])),
    probeBroll: () => Promise.resolve(ok({})),
    musicPath: (trackId) => ok(`/assets/music/${trackId}.flac`),
    maskPath: () => undefined,
    faceTrackPath: () => undefined,
    emojiPops: () => [],
    exists: () => Promise.resolve(true),
    remove: (path) => {
      removed.push(path);
      return Promise.resolve();
    },
    ...over,
  };
  return { engines, sink, seen, removed };
}

const ask = {
  plan: examplePlan(),
  analysis: exampleAnalysis(),
  startMs: 1_000,
  endMs: 2_000,
  stride: 2,
  scale: 0.5,
  outPath: '/d/w.mp4',
} as const;

describe('real DraftRenderer adapter', () => {
  it('draws the window frames into a draft encoder at the strided rate', async () => {
    const s = stub();
    const result = await createRealDraftRenderer(s.engines).video(ask);
    expect(result).toEqual(
      ok({
        firstFrame: 30,
        frameCount: 15,
        fps: { num: 15, den: 1 },
        startMs: 1_000,
        endMs: 2_000,
        mime: 'video/mp4; codecs="avc1.64002A"',
      }),
    );
    expect(s.seen.frames).toEqual(Array.from({ length: 15 }, (_, k) => 30 + 2 * k));
    expect(s.seen.encoder).toMatchObject({ outPath: '/d/w.mp4', frameCount: 15, scale: 0.5 });
    expect(s.seen.encoder).toMatchObject({ rate: { num: 15, den: 1 } });
  });

  it('is DRAFT_OUT_OF_RANGE past the source end and opens no encoder', async () => {
    const s = stub();
    const result = await createRealDraftRenderer(s.engines).video({
      ...ask,
      startMs: 20_000,
      endMs: 21_000,
    });
    expect(!result.ok && result.error.code).toBe('DRAFT_OUT_OF_RANGE');
    expect(s.seen.encoder).toBeUndefined();
  });

  it('aborts the sink and removes the .part when render fails', async () => {
    const failure = engineError('ENCODE_FAILED', 'encoder stopped');
    const s = stub({ render: () => Promise.resolve(err(failure)) });
    const result = await createRealDraftRenderer(s.engines).video(ask);
    expect(result).toEqual(err(failure));
    expect(s.sink.aborted).toBeGreaterThan(0);
    expect(s.removed).toEqual(['/d/w.mp4.part']);
  });

  it('answers ABORTED for any failure once the signal is aborted', async () => {
    const controller = new AbortController();
    const s = stub({
      render: () => {
        controller.abort();
        return Promise.resolve(err(engineError('ENCODE_FAILED', 'killed')));
      },
    });
    const result = await createRealDraftRenderer(s.engines).video({
      ...ask,
      signal: controller.signal,
    });
    expect(!result.ok && result.error.code).toBe('ABORTED');
    expect(s.removed).toEqual(['/d/w.mp4.part']);
  });

  it('builds the audio master with the plan sounds and reports the priming in seconds', async () => {
    const s = stub();
    const result = await createRealDraftRenderer(s.engines).audio({
      plan: ask.plan,
      analysis: ask.analysis,
      outPath: '/d/a.m4a',
    });
    expect(result).toEqual(ok({ mime: 'audio/mp4; codecs="mp4a.40.2"', primingSec: 0.044 }));
    expect(s.seen.audio).toMatchObject({ outPath: '/d/a.m4a' });
  });

  it('answers ABORTED when the audio is cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const s = stub({
      renderReelAudio: () => Promise.resolve(err(engineError('ENCODE_FAILED', 'killed'))),
    });
    const result = await createRealDraftRenderer(s.engines).audio({
      plan: ask.plan,
      analysis: ask.analysis,
      outPath: '/d/a.m4a',
      signal: controller.signal,
    });
    expect(!result.ok && result.error.code).toBe('ABORTED');
  });
});
