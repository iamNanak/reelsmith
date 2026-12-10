import { canvasSize, ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { BAR_SAMPLES, barSampleSize } from '../domain/bar-sample.js';
import type { ProcessRunner } from '../ports/process-runner.port.js';
import { resolveFraming, type FramingRequest } from './source-framing.js';

const LANDSCAPE = { width: 1920, height: 1080 };

/** Bar samples of a plain landscape picture: no flat edges anywhere. */
function plainSamples(): Uint8Array {
  const size = barSampleSize(LANDSCAPE);
  const all = new Uint8Array(size.width * size.height * BAR_SAMPLES);
  for (let k = 0; k < all.length; k += 1) all[k] = 40 + (k % 150);
  return all;
}

const deps = {
  runner: {
    run: () => Promise.resolve(ok({ exitCode: 0, stdout: plainSamples(), stderrTail: '' })),
  } as unknown as ProcessRunner,
  ffmpegPath: 'ffmpeg',
  ffprobePath: 'ffprobe',
};

function request(over: Partial<FramingRequest> = {}): FramingRequest {
  return {
    reader: undefined,
    plan: { spans: [], frameCount: 10, sampleCount: 10 },
    rate: { num: 10, den: 1 },
    display: LANDSCAPE,
    size: canvasSize('9:16'),
    sourcePath: '/c.mp4',
    durationMs: 1000,
    ...over,
  };
}

describe('resolveFraming', () => {
  it('crops a plain landscape clip to fill 9:16, as before', async () => {
    expect((await resolveFraming(deps, request())).fill).toBeUndefined();
  });

  it('keeps a plain landscape clip horizontal on white when asked', async () => {
    const framing = await resolveFraming(deps, request({ backdrop: 'white' }));
    expect(framing.fill?.backdrop).toBe('white');
    expect(framing.fill?.layout.band).toEqual({ x: 0, y: 0, ...LANDSCAPE });
    expect(framing.fill?.layout.picture).toEqual({ width: 1080, height: 810 });
  });

  it('leaves a clip that already fits the canvas to the normal framing on white', async () => {
    const framing = await resolveFraming(
      deps,
      request({ backdrop: 'white', size: canvasSize('16:9') }),
    );
    expect(framing.fill).toBeUndefined();
  });
});
