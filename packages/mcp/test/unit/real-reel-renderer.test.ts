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
    brollSounds: () => Promise.resolve(ok([])),
    probeBroll: () => Promise.resolve(ok({})),
    musicPath: (trackId) => ok(`/assets/music/${trackId}.flac`),
    maskPath: () => '/work/an-1/person-mask.mkv',
    faceTrackPath: () => undefined,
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

  it('passes the canvas, grade, sound effects and face track through; audio warnings join the report', async () => {
    const seen: Record<string, unknown> = {};
    const s = stub({
      openSourceFrames: (req) => {
        Object.assign(seen, {
          sourceCanvas: req.canvas,
          grade: req.grade,
          sourceFaceTrackPath: req.faceTrackPath,
        });
        return ok('source');
      },
      openReelEncoder: (req) => {
        Object.assign(seen, { encoderCanvas: req.canvas, sfx: req.sfx });
        req.onWarning?.({ code: 'SFX_CUT', message: 'Sound "s1" starts inside a cut.' });
        return Promise.resolve(ok(s.sink));
      },
      render: (req) => {
        Object.assign(seen, { renderCanvas: req.canvas, faceTrackPath: req.faceTrackPath });
        return Promise.resolve(ok(report('/out/take1 16x9.mp4')));
      },
      faceTrackPath: () => '/work/an-1/face-track.json',
    });
    const sfx = [{ id: 's1', trackId: 'whoosh', atMs: 500, gainDb: -6 }];
    const plan = examplePlan({
      canvases: ['9:16', '16:9'],
      grade: { lutId: 'warm', strength: 0.5 },
      audio: { sfx },
    });
    const result = await createRealReelRenderer(s.engines).render({
      ...request,
      plan,
      canvas: '16:9',
    });
    expect(seen).toEqual({
      sourceCanvas: '16:9',
      grade: { lutId: 'warm', strength: 0.5 },
      sourceFaceTrackPath: '/work/an-1/face-track.json',
      encoderCanvas: '16:9',
      sfx,
      renderCanvas: '16:9',
      faceTrackPath: '/work/an-1/face-track.json',
    });
    expect(result.ok && result.value.issues.map((issue) => issue.code)).toEqual(['SFX_CUT']);
  });

  it("defaults to the plan's first canvas and leaves out a missing grade and face track", async () => {
    const seen: Record<string, unknown>[] = [];
    const s = stub({
      openSourceFrames: (req) => {
        seen.push({ ...req });
        return ok('source');
      },
      render: (req) => {
        seen.push({ ...req });
        return Promise.resolve(ok(report('/out/take1.mp4')));
      },
    });
    await createRealReelRenderer(s.engines).render(request);
    expect(seen[0]).toMatchObject({ canvas: '9:16' });
    expect(seen[0]).not.toHaveProperty('grade');
    expect(seen[0]).not.toHaveProperty('faceTrackPath');
    expect(seen[1]).not.toHaveProperty('faceTrackPath');
    expect(seen[0]).not.toHaveProperty('reframe');
  });

  it.each(['face', 'center'] as const)(
    "passes the plan's reframe %s to encode with the face track; its warning joins the report",
    async (reframe) => {
      const seen: Record<string, unknown>[] = [];
      const s = stub({
        openSourceFrames: (req) => {
          seen.push({ reframe: req.reframe, faceTrackPath: req.faceTrackPath });
          req.onWarning?.({ code: 'REFRAME_NO_FACE_TRACK', message: 'no face track' });
          return ok('source');
        },
        faceTrackPath: () => '/work/an-1/face-track.json',
      });
      const plan = examplePlan({ reframe });
      const result = await createRealReelRenderer(s.engines).render({ ...request, plan });
      expect(seen).toEqual([{ reframe, faceTrackPath: '/work/an-1/face-track.json' }]);
      expect(result.ok && result.value.issues).toEqual([
        { severity: 'warning', code: 'REFRAME_NO_FACE_TRACK', path: '', message: 'no face track' },
      ]);
    },
  );

  it('gives a missing LUT or sound file the command that rebuilds the bundled assets', async () => {
    const missing = engineError('LUT_MISSING', 'The LUT "warm" is listed but its file is missing.');
    const s = stub({ openSourceFrames: () => err(missing) });
    const result = await createRealReelRenderer(s.engines).render(request);
    expect(!result.ok && result.error.hint).toContain(
      'pnpm --filter @reelsmith/encode assets:generate',
    );
  });

  it("gives encode the plan's music as an installed file, with its gain, fit, fade and ducking", async () => {
    const seen: unknown[] = [];
    const s = stub({
      openReelEncoder: (req) => {
        seen.push(req.music);
        return Promise.resolve(ok(s.sink));
      },
    });
    await createRealReelRenderer(s.engines).render(request);
    expect(seen).toEqual([
      {
        path: '/assets/music/lofi-warm-01.flac',
        fit: 'loop',
        gainDb: -8,
        fadeOutMs: 1500,
        duckDb: 12,
      },
    ]);
  });

  it('fails with ASSET_NOT_INSTALLED and the install call before ffmpeg when the track is not installed', async () => {
    const hint =
      'Tell the user the size, then call install_assets {"ids":["music:lofi-warm-01"]} and try again.';
    const missing = engineError('ASSET_NOT_INSTALLED', 'not installed', hint);
    const s = stub({ musicPath: () => err(missing) });
    const result = await createRealReelRenderer(s.engines).render(request);
    expect(result).toEqual(err(missing));
    expect(s.calls).toEqual([]);
  });

  it('leaves music out when the plan has none', async () => {
    const seen: Record<string, unknown>[] = [];
    const s = stub({
      openReelEncoder: (req) => {
        seen.push({ ...req });
        return Promise.resolve(ok(s.sink));
      },
    });
    const plan = examplePlan({ audio: {} });
    await createRealReelRenderer(s.engines).render({ ...request, plan });
    expect(seen[0]).not.toHaveProperty('music');
  });

  it('gives encode the voice clean-up and censor ranges, and none when not asked', async () => {
    const seen: Record<string, unknown>[] = [];
    const s = stub({
      openReelEncoder: (req) => {
        seen.push({ ...req });
        return Promise.resolve(ok(s.sink));
      },
    });
    const voice = {
      enhance: 'standard' as const,
      censor: { mode: 'bleep' as const, ranges: [{ startMs: 100, endMs: 300 }] },
    };
    await createRealReelRenderer(s.engines).render({ ...request, voice });
    await createRealReelRenderer(s.engines).render(request);
    expect(seen[0]?.['voice']).toEqual(voice);
    expect(seen[1]).not.toHaveProperty('voice');
  });

  it('does not open the encoder when the source cannot be opened', async () => {
    const s = stub({ openSourceFrames: () => err(engineError('NOTHING_KEPT', 'all cut')) });
    const result = await createRealReelRenderer(s.engines).render(request);
    expect(!result.ok && result.error.code).toBe('NOTHING_KEPT');
    expect(s.calls).toEqual([]);
  });
});
