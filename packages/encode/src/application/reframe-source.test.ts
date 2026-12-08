import { canvasSize, err, ok, engineError } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { FrameSpanPlan } from '../domain/frame-spans.js';
import { reframePath } from '../domain/reframe-path.js';
import type { FaceTrackReader } from '../ports/face-track-reader.port.js';
import { resolveReframe, type ReframeRequest } from './reframe-source.js';

const plan: FrameSpanPlan = {
  spans: [
    { startFrame: 0, endFrame: 30, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 48_000 },
  ],
  frameCount: 30,
  sampleCount: 48_000,
};
const samples = Array.from({ length: 30 }, (_, n) => ({
  atMs: Math.round((n * 1000) / 30),
  box: { x: 0.1, y: 0.3, w: 0.1, h: 0.2 },
}));
const track = { version: 1, samples };
const reader = (value: unknown): FaceTrackReader => ({ read: () => Promise.resolve(ok(value)) });

/** Fields to change; `undefined` removes one. */
type Over = { [K in keyof ReframeRequest]?: ReframeRequest[K] | undefined };

/** A 16:9 source on a 9:16 canvas, face on the left: auto-reframe moves the crop. */
function request(over: Over = {}): ReframeRequest {
  return {
    reader: reader(track),
    faceTrackPath: '/work/a1/face-track.json',
    plan,
    rate: { num: 30, den: 1 },
    display: { width: 1920, height: 1080 },
    size: canvasSize('9:16'),
    ...over,
  } as ReframeRequest;
}

const NO_TRACK = 'REFRAME_NO_FACE_TRACK';

describe('resolveReframe', () => {
  it('follows the face by default, exactly as reframePath does', async () => {
    const expected = reframePath({ ...request(), samples });

    expect(expected).toBeDefined();
    expect(await resolveReframe(request())).toEqual({ path: expected });
    expect(await resolveReframe(request({ reframe: 'face' }))).toEqual({ path: expected });
  });

  it('takes the centre crop for center, quietly, even with a face track', async () => {
    expect(await resolveReframe(request({ reframe: 'center' }))).toEqual({});
  });

  it('says nothing when the canvas already shows the whole frame', async () => {
    const portrait = request({ display: { width: 1080, height: 1920 }, faceTrackPath: undefined });

    expect(await resolveReframe(portrait)).toEqual({});
  });

  it('never reframes, quietly, when encode has no face-track reader', async () => {
    expect(await resolveReframe(request({ reader: undefined }))).toEqual({});
  });

  it.each([
    ['no face track', { faceTrackPath: undefined }, 'no face track'],
    [
      'an unreadable track',
      { reader: { read: () => Promise.resolve(err(engineError('IO', 'gone'))) } },
      'could not be read',
    ],
    ['an invalid track', { reader: reader({ version: 9 }) }, 'not valid'],
    ['a track with no face', { reader: reader({ version: 1, samples: [] }) }, 'never found'],
  ] as const)('falls back to the centre crop with a warning on %s', async (_, over, text) => {
    const outcome = await resolveReframe(request(over));

    expect(outcome.path).toBeUndefined();
    expect(outcome.warning?.code).toBe(NO_TRACK);
    expect(outcome.warning?.message).toContain(text);
    expect(outcome.warning?.message).toContain('centre crop');
  });
});
