import {
  engineError,
  err,
  ok,
  type EngineError,
  type PlanIssue,
  type RenderReport,
  type Result,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  createRealReelRenderer,
  type ReelEngines,
} from '../../src/adapters/real/real-reel-renderer.adapter.js';
import { exampleAnalysis, examplePlan } from '../fixtures.js';

interface Sink {
  aborted: number;
  abort(): Promise<void>;
}

function report(outputPath: string): RenderReport {
  return {
    version: 1,
    outputPath,
    durationMs: 1000,
    frameRate: { num: 30, den: 1 },
    frames: 30,
    captionEvents: [],
    cueEvents: [],
    stageMs: { render: 1 },
    issues: [],
  };
}

interface Stub {
  readonly engines: ReelEngines<string, Sink>;
  readonly sink: Sink;
  readonly calls: string[];
  readonly removed: string[];
}

function stub(over: Partial<ReelEngines<string, Sink>> = {}): Stub {
  const calls: string[] = [];
  const removed: string[] = [];
  const sink: Sink = {
    aborted: 0,
    abort: () => {
      sink.aborted += 1;
      return Promise.resolve();
    },
  };
  const engines: ReelEngines<string, Sink> = {
    openSourceFrames: (req) => {
      calls.push(`source mask=${req.maskPath ?? 'none'}`);
      req.onWarning?.({ code: 'MASK_SHORT', message: 'mask is short' });
      return ok('source');
    },
    openReelEncoder: (req) => {
      calls.push(`encoder ${req.outPath}`);
      return Promise.resolve(ok(sink));
    },
    render: (req) => {
      calls.push(`render ${req.source}`);
      return Promise.resolve(ok(report('/out/take1.mp4')));
    },
    validateStyleSlots: () => Promise.resolve([]),
    maskPath: () => '/work/an-1/person-mask.mkv',
    exists: () => Promise.resolve(true),
    remove: (path) => {
      removed.push(path);
      return Promise.resolve();
    },
    ...over,
  };
  return { engines, sink, calls, removed };
}

const request = { plan: examplePlan(), analysis: exampleAnalysis(), outPath: '/out/take1.mp4' };

describe('real ReelRenderer adapter', () => {
  it('opens the source with the mask, then the encoder, then renders; source warnings become report issues', async () => {
    const s = stub();
    const result = await createRealReelRenderer(s.engines).render(request);
    expect(s.calls).toEqual([
      'source mask=/work/an-1/person-mask.mkv',
      'encoder /out/take1.mp4',
      'render source',
    ]);
    expect(result.ok && result.value.issues).toEqual([
      { severity: 'warning', code: 'MASK_SHORT', path: '', message: 'mask is short' },
    ]);
    expect(s.removed).toEqual([]);
  });

  it('aborts the sink and removes the .part when render fails', async () => {
    const failure = engineError('ENCODE_FAILED', 'encoder stopped');
    const s = stub({ render: () => Promise.resolve(err(failure)) });
    const result = await createRealReelRenderer(s.engines).render(request);
    expect(result).toEqual(err(failure));
    expect(s.sink.aborted).toBeGreaterThan(0);
    expect(s.removed).toEqual(['/out/take1.mp4.part']);
  });

  it('aborts the sink and rethrows when render throws a bug', async () => {
    const s = stub({ render: () => Promise.reject(new Error('bug')) });
    await expect(createRealReelRenderer(s.engines).render(request)).rejects.toThrow('bug');
    expect(s.sink.aborted).toBe(1);
  });

  it('reports ABORTED for any failure after a cancel', async () => {
    const controller = new AbortController();
    const s = stub({
      render: () => {
        controller.abort();
        return Promise.resolve(err(engineError('INPUT_CORRUPT', 'ffmpeg was killed')));
      },
    });
    const result = await createRealReelRenderer(s.engines).render({
      ...request,
      signal: controller.signal,
    });
    expect(!result.ok && result.error.code).toBe('ABORTED');
    expect(s.removed).toEqual(['/out/take1.mp4.part']);
  });

  it('fails before starting ffmpeg when the clip is gone or the style rejects the plan', async () => {
    const gone = stub({ exists: () => Promise.resolve(false) });
    const missing = await createRealReelRenderer(gone.engines).render(request);
    expect(!missing.ok && missing.error.code).toBe('CLIP_NOT_FOUND');
    expect(gone.calls).toEqual([]);

    const issue: PlanIssue = {
      severity: 'error',
      code: 'STYLE_UNKNOWN',
      path: 'style.id',
      message: 'There is no style "x".',
      hint: 'Did you mean `billboard`?',
    };
    const badStyle = stub({ validateStyleSlots: () => Promise.resolve([issue]) });
    const result: Result<RenderReport, EngineError> = await createRealReelRenderer(
      badStyle.engines,
    ).render(request);
    expect(result).toEqual(
      err({
        code: 'STYLE_UNKNOWN',
        message: 'There is no style "x". at style.id',
        hint: 'Did you mean `billboard`?',
      }),
    );
    expect(badStyle.calls).toEqual([]);
  });

  it('does not open the encoder when the source cannot be opened', async () => {
    const s = stub({ openSourceFrames: () => err(engineError('NOTHING_KEPT', 'all cut')) });
    const result = await createRealReelRenderer(s.engines).render(request);
    expect(!result.ok && result.error.code).toBe('NOTHING_KEPT');
    expect(s.calls).toEqual([]);
  });
});
