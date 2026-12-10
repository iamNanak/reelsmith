import { AnalysisSchema, engineError, err, ok, type TimeRange } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeMedia } from '../../src/adapters/fake-media.adapter.js';
import { createMemoryPartStore } from '../../src/adapters/parts.adapter.js';
import {
  createFakeModelStore,
  createFixedClock,
  createMemoryAnalysisStore,
  createNoopMasker,
} from '../../src/adapters/support.adapter.js';
import { createAnalyzer, type AnalyzeRequest } from '../../src/application/analyze-clip.js';
import type { ProbeFacts } from '../../src/domain/probe.js';
import type { RawToken } from '../../src/domain/tokens-to-words.js';
import type { FaceTracker } from '../../src/ports/face.port.js';
import type { AudioExtractor } from '../../src/ports/media.port.js';
import type { TranscribeRequest } from '../../src/ports/speech.port.js';

const SOURCE = '/videos/podcast.mp4';
const DURATION_MS = 1_500_000;
const facts: ProbeFacts = {
  durationMs: DURATION_MS,
  width: 1280,
  height: 720,
  rotation: 0,
  avgFrameRate: { num: 30, den: 1 },
  rFrameRate: { num: 30, den: 1 },
  hasAudio: true,
  transfer: 'sdr',
  streamColour: { height: 720 },
  videoCodec: 'h264',
  containerFormat: 'mov',
};
const MODELS = {
  'whisper-base.en': '/models/ggml-base.en.bin',
  'whisper-small': '/models/ggml-small.bin',
  'silero-vad-v6.2.0': '/models/ggml-silero-v6.2.0.bin',
};

/** The words actually spoken: one every 310 ms, a sentence end every tenth word. */
const truth = Array.from({ length: 4_800 }, (_, i) => ({
  text: ` w${String(i)}${i % 10 === 9 ? '.' : ''}`,
  startMs: 100 + i * 310,
  endMs: 350 + i * 310,
}));

/**
 * Audio cut by range, and a whisper that hears only the words inside its WAV's range (at
 * chunk-relative times, jittered by ±40 ms as real chunks are), with VAD hearing it all.
 */
function chunkedWorld(options: { language?: string } = {}) {
  const ranges = new Map<string, TimeRange>();
  const requests: TranscribeRequest[] = [];
  const media = createFakeMedia({
    [SOURCE]: { facts, file: { sizeBytes: 9e8, sha256: 'feedface0001'.repeat(5) + 'abcd' } },
  });
  const audio: AudioExtractor = {
    extract: ({ output, range, signal }) => {
      if (signal?.aborted === true) return Promise.resolve(err(engineError('ABORTED', 'stop')));
      ranges.set(output, range ?? { startMs: 0, endMs: DURATION_MS });
      return Promise.resolve(ok(undefined));
    },
  };
  const tokensFor = (range: TimeRange): RawToken[] =>
    truth
      .filter((word) => word.startMs >= range.startMs && word.endMs <= range.endMs)
      .map((word, i) => ({
        bytes: new TextEncoder().encode(word.text),
        startMs: word.startMs - range.startMs + ((i % 3) - 1) * 40,
        endMs: word.endMs - range.startMs,
        p: 0.9,
      }));
  const rangeOf = (wav: string) => ranges.get(wav) ?? { startMs: 0, endMs: 0 };
  const transcriber = {
    transcribe: (req: TranscribeRequest) => {
      requests.push(req);
      const language = options.language ?? 'en';
      return Promise.resolve(ok({ language, tokens: tokensFor(rangeOf(req.wavPath)) }));
    },
  };
  const vad = {
    detect: ({ wavPath }: { wavPath: string }) => {
      const range = rangeOf(wavPath);
      return Promise.resolve(ok([{ startMs: 0, endMs: range.endMs - range.startMs }]));
    },
  };
  return { media, audio, transcriber, vad, requests, ranges };
}

function setup(world = chunkedWorld(), extra: { faces?: FaceTracker } = {}) {
  const parts = createMemoryPartStore();
  const store = createMemoryAnalysisStore();
  const analyzer = createAnalyzer({
    probe: world.media.probe,
    files: world.media.inspector,
    audio: world.audio,
    stills: world.media.stills,
    transcriber: world.transcriber,
    vad: world.vad,
    masker: createNoopMasker(),
    models: createFakeModelStore(MODELS),
    store,
    clock: createFixedClock('2026-12-10T10:00:00.000Z'),
    parts,
    ...extra,
  });
  return { analyzer, parts, store, world };
}

const request = (changes: Partial<AnalyzeRequest> = {}): AnalyzeRequest => ({
  path: SOURCE,
  workDir: '/home/.work',
  language: 'en',
  ...changes,
});

const bare = (text: string) => text.trim().replace(/\.$/u, '');

describe('analyzeClip on a 25-minute source', () => {
  it('transcribes it in three overlapping chunks and keeps every word exactly once', async () => {
    const { analyzer, world } = setup();
    const stages: string[] = [];
    const result = await analyzer.analyzeClip(request({ onProgress: (p) => stages.push(p.stage) }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const analysis = result.value;
    expect(AnalysisSchema.safeParse(analysis).success).toBe(true);
    expect(analysis.media.durationMs).toBe(DURATION_MS);
    expect(analysis.transcript.model).toBe('whisper-base.en');
    expect(analysis.transcript.words.map((w) => bare(w.text))).toEqual(
      truth.map((w) => bare(w.text)),
    );
    expect(analysis.transcript.words.map((w) => w.i)).toEqual(truth.map((_, i) => i));
    expect([...world.ranges.values()]).toEqual([
      { startMs: 0, endMs: 600_000 },
      { startMs: 590_000, endMs: 1_190_000 },
      { startMs: 1_180_000, endMs: 1_500_000 },
    ]);
    expect(stages).toEqual(
      expect.arrayContaining(['transcribe 1/3', 'transcribe 2/3', 'transcribe 3/3', 'done']),
    );
    expect(analysis.masks.person).toBe('unavailable');
    expect(analysis.faces).toBeUndefined();
    expect(analysis.speech).toEqual([{ startMs: 0, endMs: DURATION_MS }]);
  });

  it('resumes after a stop from the chunks already saved', async () => {
    const { analyzer, parts, world } = setup();
    const controller = new AbortController();
    const stopped = await analyzer.analyzeClip(
      request({
        signal: controller.signal,
        onProgress: (p) => {
          if (p.stage === 'transcribe 3/3') controller.abort();
        },
      }),
    );
    expect(!stopped.ok && stopped.error.code).toBe('ABORTED');
    expect([...parts.files.keys()].filter((k) => k.endsWith('.json'))).toHaveLength(2);
    const before = world.requests.length;
    const resumed = await analyzer.analyzeClip(request());
    expect(resumed.ok).toBe(true);
    expect(world.requests.length - before).toBe(1);
    expect(world.requests.at(-1)?.wavPath).toMatch(/chunks\/chunk-02\.wav$/u);
  });

  it('keeps the language the first chunk detected for the later chunks', async () => {
    const { analyzer, world } = setup(chunkedWorld({ language: 'hi' }));
    const result = await analyzer.analyzeClip(request({ language: 'auto' }));
    expect(result.ok).toBe(true);
    expect(world.requests.map((r) => r.language)).toEqual(['auto', 'hi', 'hi']);
    expect(world.requests.map((r) => r.maxContext)).toEqual([0, 0, 0]);
    expect(result.ok && result.value.transcript.model).toBe('whisper-small');
  });

  it('reuses the cached long analysis even when a face tracker is wired', async () => {
    const tracked: string[] = [];
    const faces: FaceTracker = {
      track: (req) => {
        tracked.push(req.input);
        return Promise.resolve(ok('ready'));
      },
    };
    const { analyzer, world } = setup(chunkedWorld(), { faces });
    await analyzer.analyzeClip(request());
    const calls = world.requests.length;
    const again = await analyzer.analyzeClip(request());
    expect(again.ok).toBe(true);
    expect(world.requests.length).toBe(calls);
    expect(tracked).toEqual([]);
  });
});
