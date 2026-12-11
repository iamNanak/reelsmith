import {
  AnalysisSchema,
  engineError,
  err,
  ok,
  type EngineError,
  type TimeRange,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeMedia, type FakeClip } from '../../src/adapters/fake-media.adapter.js';
import { createFakeSpeech } from '../../src/adapters/fake-speech.adapter.js';
import {
  createFakeModelStore,
  createFixedClock,
  createMemoryAnalysisStore,
  createNoopMasker,
} from '../../src/adapters/support.adapter.js';
import type { AnalyzeSettings } from '../../src/application/analyze-deps.js';
import { createAnalyzer, type AnalyzeRequest } from '../../src/application/analyze-clip.js';
import type { RawToken } from '../../src/domain/tokens-to-words.js';
import type { Masker, MaskRequest } from '../../src/ports/support.port.js';
import type { ProbeFacts } from '../../src/domain/probe.js';

const CLIP = '/clips/take1.mov';
const facts: ProbeFacts = {
  durationMs: 8000,
  width: 1080,
  height: 1920,
  rotation: 0,
  avgFrameRate: { num: 30000, den: 1001 },
  rFrameRate: { num: 30000, den: 1001 },
  hasAudio: true,
  transfer: 'sdr',
  streamColour: { height: 1920 },
  videoCodec: 'h264',
  containerFormat: 'mov',
};
const clip = (changes: Partial<ProbeFacts> = {}): FakeClip => ({
  facts: { ...facts, ...changes },
  file: { sizeBytes: 12_000_000, sha256: '0123456789ab'.repeat(5) + 'cdef' },
});

const encode = (text: string) => new TextEncoder().encode(text);
const token = (text: string, startMs: number, endMs: number): RawToken => ({
  bytes: encode(text),
  startMs,
  endMs,
  p: 0.9,
});
/** "So today um I want to show you … something big", silence 2.8–5.0 s. */
const tokens = [
  token('[_BEG_]', 0, 0),
  token(' So', 500, 700),
  token(' today', 750, 1100),
  token(' um', 1300, 1500),
  token(' I', 1700, 1800),
  token(' want', 1850, 2100),
  token(' to', 2150, 2250),
  token(' show', 2300, 2600),
  token(' you', 2650, 2800),
  token(' something', 5000, 5600),
  token(' big', 5700, 6100),
];
const voice: TimeRange[] = [
  { startMs: 480, endMs: 2820 },
  { startMs: 4990, endMs: 6120 },
];
const MODELS = {
  'whisper-base.en': '/models/ggml-base.en.bin',
  'whisper-small': '/models/ggml-small.bin',
  'whisper-base': '/models/ggml-base.bin',
  'silero-vad-v6.2.0': '/models/ggml-silero-v6.2.0.bin',
};

interface Setup {
  readonly clip?: FakeClip;
  readonly models?: Record<string, string>;
  readonly speech?: TimeRange[];
  readonly settings?: Partial<AnalyzeSettings>;
  readonly masker?: Masker;
  readonly store?: ReturnType<typeof createMemoryAnalysisStore>;
  /** Files that exist across runs (e.g. masks the masker wrote). */
  readonly files?: Set<string>;
}

function setup(options: Setup = {}) {
  const media = createFakeMedia({ [CLIP]: options.clip ?? clip() }, options.files);
  const models = options.models ?? MODELS;
  const speech = createFakeSpeech({
    transcript: { language: 'en', tokens },
    speech: options.speech ?? voice,
    models: Object.values(models),
  });
  const store = options.store ?? createMemoryAnalysisStore();
  const analyzer = createAnalyzer({
    probe: media.probe,
    files: media.inspector,
    audio: media.audio,
    stills: media.stills,
    transcriber: speech.transcriber,
    vad: speech.vad,
    masker: options.masker ?? createNoopMasker(),
    models: createFakeModelStore(models),
    store,
    clock: createFixedClock('2026-12-07T10:00:00.000Z'),
    ...(options.settings ? { settings: options.settings } : {}),
  });
  return { analyzer, speech, store, media };
}

const request = (changes: Partial<AnalyzeRequest> = {}): AnalyzeRequest => ({
  path: CLIP,
  workDir: '/home/.work',
  ...changes,
});

describe('analyzeClip against fakes', () => {
  it('produces a schema-valid analysis with the frame grid, fillers, cuts and stills', async () => {
    const { analyzer } = setup();
    const result = await analyzer.analyzeClip(request());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const analysis = result.value;
    expect(AnalysisSchema.safeParse(analysis).success).toBe(true);
    expect(analysis.id).toBe('an-0123456789ab-whisper-small-v3');
    expect(analysis.media.frameRate).toEqual({ num: 30000, den: 1001 });
    expect(analysis.transcript).toMatchObject({ language: 'en', model: 'whisper-small' });
    expect(analysis.transcript.words.filter((w) => w.filler).map((w) => w.text)).toEqual(['um']);
    expect(analysis.suggestedCuts.map((cut) => cut.reason)).toEqual([
      'dead-air',
      'filler',
      'dead-air',
      'dead-air',
    ]);
    expect(analysis.stills.map((still) => still.path)).toEqual(
      [1000, 3000, 5000, 7000].map(
        (at) => `/home/.work/${analysis.id}/stills/still-${String(at)}.jpg`,
      ),
    );
    expect(analysis.masks.person).toBe('unavailable');
  });

  it('saves the analysis under <workDir>/<id> and reports progress in order', async () => {
    const { analyzer, store } = setup();
    const stages: string[] = [];
    const result = await analyzer.analyzeClip(request({ onProgress: (p) => stages.push(p.stage) }));
    const id = result.ok ? result.value.id : '';
    expect((await store.load({ id, dir: `/home/.work/${id}` })).ok).toBe(true);
    expect(stages).toEqual(['probe', 'audio', 'transcribe', 'cuts', 'stills', 'masks', 'done']);
  });

  it('uses base.en for English, forces language en, and sends no DTW or prompt by default', async () => {
    const { analyzer, speech } = setup();
    const result = await analyzer.analyzeClip(request({ language: 'en' }));
    expect(result.ok && result.value.transcript.model).toBe('whisper-base.en');
    expect(speech.requests[0]).toMatchObject({
      language: 'en',
      modelPath: MODELS['whisper-base.en'],
    });
    expect(speech.requests[0]?.dtwPreset).toBeUndefined();
    expect(speech.requests[0]?.prompt).toBeUndefined();
  });

  it('passes the DTW preset and English prompt when settings turn them on', async () => {
    const { analyzer, speech } = setup({ settings: { dtw: true, englishPrompt: 'Umm, uh,' } });
    await analyzer.analyzeClip(request({ language: 'en' }));
    expect(speech.requests[0]).toMatchObject({ dtwPreset: 'base.en', prompt: 'Umm, uh,' });
  });

  it('falls back to whisper-base when small is not downloaded', async () => {
    const rest = Object.fromEntries(
      Object.entries(MODELS).filter(([id]) => id !== 'whisper-small'),
    );
    const { analyzer } = setup({ models: rest });
    const result = await analyzer.analyzeClip(request());
    expect(result.ok && result.value.transcript.model).toBe('whisper-base');
  });

  it('returns MODEL_MISSING when no whisper model is on disk', async () => {
    const { analyzer } = setup({ models: { 'silero-vad-v6.2.0': MODELS['silero-vad-v6.2.0'] } });
    const result = await analyzer.analyzeClip(request());
    expect(!result.ok && result.error.code).toBe('MODEL_MISSING');
  });

  it('skips speech entirely for a clip without audio', async () => {
    const { analyzer, speech } = setup({ clip: clip({ hasAudio: false }), models: {} });
    const result = await analyzer.analyzeClip(request());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.transcript).toEqual({ language: 'und', model: 'none', words: [] });
    expect(result.value.speech).toEqual([]);
    expect(result.value.suggestedCuts).toEqual([]);
    expect(speech.requests).toEqual([]);
  });

  it('drops every word and suggests no cuts when VAD hears no speech (music only)', async () => {
    const { analyzer } = setup({ speech: [] });
    const result = await analyzer.analyzeClip(request());
    expect(result.ok && result.value.transcript.words).toEqual([]);
    expect(result.ok && result.value.suggestedCuts).toEqual([]);
  });

  it.each([
    ['CLIP_NOT_FOUND', request({ path: '/clips/missing.mov' }), {}],
    ['CLIP_TOO_SHORT', request(), { clip: clip({ durationMs: 900 }) }],
    ['CLIP_TOO_LONG', request(), { clip: clip({ durationMs: 3 * 3_600_000 + 1 }) }],
    ['ABORTED', request({ signal: AbortSignal.abort() }), {}],
  ] as const)('returns %s', async (code, req, options: Setup) => {
    const result = await setup(options).analyzer.analyzeClip(req);
    expect(!result.ok && result.error.code).toBe(code);
  });

  it('returns the saved analysis on a second run without transcribing again', async () => {
    const { analyzer, speech } = setup();
    const first = await analyzer.analyzeClip(request());
    const second = await analyzer.analyzeClip(request());
    expect(second).toEqual(first);
    expect(speech.requests).toHaveLength(1);
  });
});

describe('analyzeClip person masks', () => {
  /** Records requests; on 'ready' it "writes" person-mask.mkv into `files`. */
  function recordingMasker(answer: Awaited<ReturnType<Masker['mask']>>) {
    const requests: MaskRequest[] = [];
    const files = new Set<string>();
    const masker: Masker = {
      mask: (req) => {
        requests.push(req);
        if (answer.ok && answer.value === 'ready') files.add(`${req.outDir}/person-mask.mkv`);
        return Promise.resolve(answer);
      },
    };
    return { masker, requests, files };
  }

  it('passes the clip, its folder and its media facts to the masker', async () => {
    const { masker, requests } = recordingMasker(ok('ready'));
    const result = await setup({ masker }).analyzer.analyzeClip(request());
    expect(result.ok && result.value.masks.person).toBe('ready');
    const id = result.ok ? result.value.id : '';
    expect(requests[0]).toMatchObject({ input: CLIP, outDir: `/home/.work/${id}` });
    expect(requests[0]?.media.frameRate).toEqual({ num: 30000, den: 1001 });
  });

  it.each(['TOOL_MISSING', 'HELPER_BLOCKED', 'UNSUPPORTED_OS', 'MASK_FAILED'])(
    'turns a %s mask failure into masks.person unavailable plus a warning',
    async (code) => {
      const { masker } = recordingMasker(err(engineError(code, 'no mask', 'a hint')));
      const warnings: EngineError[] = [];
      const notes: string[] = [];
      const result = await setup({ masker }).analyzer.analyzeClip(
        request({
          onWarning: (w) => warnings.push(w),
          onProgress: (p) => p.note !== undefined && notes.push(p.note),
        }),
      );
      expect(result.ok && result.value.masks.person).toBe('unavailable');
      expect(warnings).toEqual([{ code, message: 'no mask', hint: 'a hint' }]);
      expect(notes.some((note) => note.includes(code))).toBe(true);
    },
  );

  it('still fails with ABORTED when the masker was cancelled', async () => {
    const { masker } = recordingMasker(err(engineError('ABORTED', 'cancelled')));
    const result = await setup({ masker }).analyzer.analyzeClip(request());
    expect(!result.ok && result.error.code).toBe('ABORTED');
  });

  it('re-uses a cached mask only when the clip hash and pipeline version both match', async () => {
    const { masker, requests, files } = recordingMasker(ok('ready'));
    // One store across runs, so a cache hit shows up as no new masker request.
    const store = createMemoryAnalysisStore();
    const runWith = (options: Setup) =>
      setup({ masker, store, files, ...options }).analyzer.analyzeClip(request());
    const first = await runWith({});
    expect(await runWith({})).toEqual(first);
    expect(requests).toHaveLength(1);
    await runWith({ settings: { pipelineVersion: 99 } });
    expect(requests).toHaveLength(2);
    await runWith({ clip: { ...clip(), file: { sizeBytes: 1, sha256: 'f'.repeat(64) } } });
    expect(requests).toHaveLength(3);
  });
});
