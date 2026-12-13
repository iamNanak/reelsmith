import { engineError } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { createFsFontProvider } from '../src/adapters/fs-font-provider.adapter.js';
import { createFakePainter } from './fakes/fake-painter.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job, STYLES_DIR } from './render-harness.js';

const RATE = { num: 30, den: 1 };

/** What encode's EncodeFailure looks like: an Error carrying an EngineError. */
function encodeFailure(code: string): Error {
  return Object.assign(new Error(`${code}: boom`), { error: engineError(code, 'ffmpeg died.') });
}

function render(options: Parameters<typeof syntheticSource>[0], sink = recordingSink()) {
  return {
    sink,
    result: job(fakeHarness())({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: syntheticSource({ rate: RATE, ...options }),
      sink,
    }),
  };
}

describe('render loop failures', { timeout: 60_000 }, () => {
  it('stops on abort mid-render: sink.abort(), then ABORTED', async () => {
    const controller = new AbortController();
    const sink = recordingSink({
      onWrite: (index) => {
        if (index === 2) controller.abort();
      },
    });
    const result = await job(fakeHarness())({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 10, rate: RATE }),
      sink,
      signal: controller.signal,
    });
    expect(result.ok ? undefined : result.error.code).toBe('ABORTED');
    expect(sink.hashes).toHaveLength(3);
    expect(sink.state).toEqual({ closed: false, aborted: true });
  });

  it('a cancel during set-up stops before a painter is made (a replaced draft frees nothing it never made)', async () => {
    const controller = new AbortController();
    const fonts = createFsFontProvider({ stylesDir: STYLES_DIR });
    let painters = 0;
    const harness = fakeHarness({
      fonts: {
        ...fonts,
        bundled: () => {
          controller.abort();
          return fonts.bundled();
        },
      },
      createPainter: ({ size }) => {
        painters += 1;
        return Promise.resolve(createFakePainter(size));
      },
    });
    const sink = recordingSink();
    const result = await job(harness)({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 10, rate: RATE }),
      sink,
      signal: controller.signal,
    });
    expect(result.ok ? undefined : result.error.code).toBe('ABORTED');
    expect(painters).toBe(0);
    expect(sink.hashes).toHaveLength(0);
  });

  it('stops when sink.write rejects (encoder died) and passes its error on', async () => {
    const { sink, result } = render(
      { frameCount: 10 },
      recordingSink({ failAt: { at: 3, cause: encodeFailure('ENCODE_FAILED') } }),
    );
    const done = await result;
    expect(done.ok ? undefined : done.error).toEqual({
      code: 'ENCODE_FAILED',
      message: 'ffmpeg died.',
    });
    expect(sink.hashes).toHaveLength(3);
    expect(sink.state).toEqual({ closed: false, aborted: true });
  });

  it('wraps a plain write rejection as ENCODE_FAILED', async () => {
    const { result } = render(
      { frameCount: 4 },
      recordingSink({ failAt: { at: 0, cause: new Error('EPIPE') } }),
    );
    const done = await result;
    expect(done.ok ? undefined : done.error.code).toBe('ENCODE_FAILED');
  });

  it('fails SOURCE_SHORT when the source ends more than one frame early', async () => {
    const { sink, result } = render({ frameCount: 6, deliver: 4 });
    const done = await result;
    expect(done.ok ? undefined : done.error.code).toBe('SOURCE_SHORT');
    expect(sink.state).toEqual({ closed: false, aborted: true });
  });

  it('repeats the last frame when the source ends exactly one frame early', async () => {
    const { sink, result } = render({ frameCount: 4, deliver: 3 });
    const done = await result;
    expect(done.ok && done.value.frames).toBe(4);
    expect(sink.hashes[3]).toBe(sink.hashes[2]);
    expect(sink.state.closed).toBe(true);
  });

  it('ignores extra source frames beyond frameCount', async () => {
    const { sink, result } = render({ frameCount: 3, deliver: 6 });
    expect((await result).ok).toBe(true);
    expect(sink.hashes).toHaveLength(3);
  });

  it('passes on an error the source throws mid-stream, and aborts the sink', async () => {
    const { sink, result } = render({
      frameCount: 5,
      failAt: { at: 2, cause: encodeFailure('INPUT_CORRUPT') },
    });
    const done = await result;
    expect(done.ok ? undefined : done.error.code).toBe('INPUT_CORRUPT');
    expect(sink.state).toEqual({ closed: false, aborted: true });
  });

  it('fails SOURCE_SIZE_MISMATCH on frames not at the canvas size, and aborts the sink', async () => {
    const { sink, result } = render({ frameCount: 2, size: { width: 720, height: 1280 } });
    const done = await result;
    expect(done.ok ? undefined : done.error).toMatchObject({
      code: 'SOURCE_SIZE_MISMATCH',
      message: expect.stringContaining('720×1280') as unknown,
    });
    expect(sink.state).toEqual({ closed: false, aborted: true });
  });

  it('returns the close error without aborting a sink that is closing', async () => {
    const failed = { ok: false as const, error: engineError('OUTPUT_INVALID', 'Bad MP4.') };
    const { sink, result } = render({ frameCount: 2 }, recordingSink({ closeResult: failed }));
    const done = await result;
    expect(done.ok ? undefined : done.error.code).toBe('OUTPUT_INVALID');
    expect(sink.state).toEqual({ closed: true, aborted: false });
  });
});
