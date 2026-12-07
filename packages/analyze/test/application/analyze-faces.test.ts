// analyzeClip with an optional face tracker: analysis.faces, warnings and caching.
import { AnalysisSchema, engineError, err, ok, type EngineError } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeMedia, type FakeClip } from '../../src/adapters/fake-media.adapter.js';
import { createFakeSpeech } from '../../src/adapters/fake-speech.adapter.js';
import {
  createFakeModelStore,
  createFixedClock,
  createMemoryAnalysisStore,
  createNoopMasker,
} from '../../src/adapters/support.adapter.js';
import { createAnalyzer } from '../../src/application/analyze-clip.js';
import type { FaceTracker, FaceTrackRequest } from '../../src/ports/face.port.js';

const CLIP = '/clips/silent.mov';
const clip: FakeClip = {
  facts: {
    durationMs: 4000,
    width: 1080,
    height: 1920,
    rotation: 0,
    avgFrameRate: { num: 30, den: 1 },
    hasAudio: false,
    transfer: 'sdr',
    streamColour: { height: 1920 },
    videoCodec: 'h264',
    containerFormat: 'mov',
  },
  file: { sizeBytes: 1000, sha256: 'c'.repeat(64) },
};

function recordingTracker(answer: Awaited<ReturnType<FaceTracker['track']>>) {
  const requests: FaceTrackRequest[] = [];
  const tracker: FaceTracker = {
    track: (req) => {
      requests.push(req);
      return Promise.resolve(answer);
    },
  };
  return { tracker, requests };
}

function analyzer(
  options: { faces?: FaceTracker; store?: ReturnType<typeof createMemoryAnalysisStore> } = {},
) {
  const media = createFakeMedia({ [CLIP]: clip });
  const speech = createFakeSpeech({
    transcript: { language: 'en', tokens: [] },
    speech: [],
    models: [],
  });
  return createAnalyzer({
    probe: media.probe,
    files: media.inspector,
    audio: media.audio,
    stills: media.stills,
    transcriber: speech.transcriber,
    vad: speech.vad,
    masker: createNoopMasker(),
    ...(options.faces ? { faces: options.faces } : {}),
    models: createFakeModelStore({}),
    store: options.store ?? createMemoryAnalysisStore(),
    clock: createFixedClock('2026-12-07T10:00:00.000Z'),
  });
}

const request = { path: CLIP, workDir: '/home/.work' };

describe('analyzeClip face track', () => {
  it('leaves faces out when no tracker is wired', async () => {
    const result = await analyzer().analyzeClip(request);
    expect(result.ok && 'faces' in result.value).toBe(false);
  });

  it('records faces: ready and passes the clip, its folder and media facts', async () => {
    const { tracker, requests } = recordingTracker(ok('ready'));
    const result = await analyzer({ faces: tracker }).analyzeClip(request);
    expect(result.ok && result.value.faces).toBe('ready');
    expect(result.ok && AnalysisSchema.safeParse(result.value).success).toBe(true);
    expect(requests[0]).toMatchObject({ input: CLIP, media: { width: 1080, height: 1920 } });
    expect(requests[0]?.outDir).toMatch(/^\/home\/\.work\/an-/);
  });

  it.each(['MODEL_MISSING', 'TOOL_MISSING', 'FACE_TRACK_FAILED'])(
    'turns a %s face-track failure into faces: unavailable plus a warning',
    async (code) => {
      const { tracker } = recordingTracker(err(engineError(code, 'no faces')));
      const warnings: EngineError[] = [];
      const notes: string[] = [];
      const result = await analyzer({ faces: tracker }).analyzeClip({
        ...request,
        onWarning: (warning) => warnings.push(warning),
        onProgress: (p) => p.note !== undefined && notes.push(p.note),
      });
      expect(result.ok && result.value.faces).toBe('unavailable');
      expect(warnings).toEqual([{ code, message: 'no faces' }]);
      expect(notes.some((note) => note.startsWith('Face track unavailable'))).toBe(true);
    },
  );

  it('still fails with ABORTED when the face track was cancelled', async () => {
    const { tracker } = recordingTracker(err(engineError('ABORTED', 'cancelled')));
    const result = await analyzer({ faces: tracker }).analyzeClip(request);
    expect(!result.ok && result.error.code).toBe('ABORTED');
  });

  it('redoes a cached analysis that has no face track once a tracker is wired', async () => {
    const store = createMemoryAnalysisStore();
    await analyzer({ store }).analyzeClip(request);
    const { tracker, requests } = recordingTracker(ok('none'));
    const again = await analyzer({ faces: tracker, store }).analyzeClip(request);
    expect(again.ok && again.value.faces).toBe('none');
    await analyzer({ faces: tracker, store }).analyzeClip(request);
    expect(requests).toHaveLength(1);
  });
});
