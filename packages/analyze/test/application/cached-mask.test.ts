import { engineError, err, ok, type EngineError } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeMedia } from '../../src/adapters/fake-media.adapter.js';
import { createFakeSpeech } from '../../src/adapters/fake-speech.adapter.js';
import {
  createFakeModelStore,
  createFixedClock,
  createMemoryAnalysisStore,
} from '../../src/adapters/support.adapter.js';
import { createAnalyzer, type AnalyzeRequest } from '../../src/application/analyze-clip.js';
import type { Masker, MaskRequest } from '../../src/ports/support.port.js';

// A cache hit whose person-mask.mkv was deleted (F2). No audio, so no models are needed.
const CLIP = '/clips/silent.mov';
const WORK = '/home/.work';
const media = {
  facts: {
    durationMs: 4000,
    width: 1080,
    height: 1920,
    rotation: 0 as const,
    avgFrameRate: { num: 30, den: 1 },
    rFrameRate: { num: 30, den: 1 },
    hasAudio: false,
    transfer: 'sdr' as const,
    streamColour: { height: 1920 },
    videoCodec: 'h264',
    containerFormat: 'mov',
  },
  file: { sizeBytes: 1, sha256: 'c'.repeat(64) },
};

type Answer = Awaited<ReturnType<Masker['mask']>>;

/** A masker that answers from a queue and "writes" the mask file on 'ready'. */
function world(answers: Answer[]) {
  const files = new Set<string>();
  const requests: MaskRequest[] = [];
  const masker: Masker = {
    mask: (req) => {
      requests.push(req);
      const answer = answers.shift() ?? ok('ready');
      if (answer.ok && answer.value === 'ready') files.add(`${req.outDir}/person-mask.mkv`);
      return Promise.resolve(answer);
    },
  };
  const fake = createFakeMedia({ [CLIP]: media }, files);
  const store = createMemoryAnalysisStore();
  const analyzer = createAnalyzer({
    probe: fake.probe,
    files: fake.inspector,
    audio: fake.audio,
    stills: fake.stills,
    ...createFakeSpeech({ transcript: { language: 'en', tokens: [] }, speech: [], models: [] }),
    masker,
    models: createFakeModelStore({}),
    store,
    clock: createFixedClock('2026-12-07T10:00:00.000Z'),
  });
  return { analyzer, files, requests, store };
}

const request = (changes: Partial<AnalyzeRequest> = {}): AnalyzeRequest => ({
  path: CLIP,
  workDir: WORK,
  ...changes,
});

/** First run makes a 'ready' analysis; then the mask file is deleted. */
async function cachedThenDeleted(answers: Answer[]) {
  const w = world([ok('ready'), ...answers]);
  const first = await w.analyzer.analyzeClip(request());
  if (!first.ok) throw new Error(first.error.message);
  const maskPath = `${WORK}/${first.value.id}/person-mask.mkv`;
  w.files.delete(maskPath);
  return { ...w, first: first.value, maskPath };
}

describe('analyzeClip cache hit with a deleted person mask', () => {
  it('does not run the masker again when the mask file is still there', async () => {
    const w = world([ok('ready')]);
    const first = await w.analyzer.analyzeClip(request());
    const second = await w.analyzer.analyzeClip(request());
    expect(second).toEqual(first);
    expect(w.requests).toHaveLength(1);
  });

  it('runs only the mask stage again, keeps "ready" and saves it', async () => {
    const w = await cachedThenDeleted([]);
    const signal = new AbortController().signal;
    const second = await w.analyzer.analyzeClip(request({ signal }));
    expect(second).toEqual(ok(w.first));
    expect(w.requests).toHaveLength(2);
    expect(w.requests[1]).toMatchObject({ input: CLIP, outDir: `${WORK}/${w.first.id}`, signal });
    expect(w.requests[1]?.media).toEqual(w.first.media);
    expect(w.files.has(w.maskPath)).toBe(true);
  });

  it('records "unavailable" with a warning when the re-mask fails, and saves that', async () => {
    const w = await cachedThenDeleted([err(engineError('MASK_FAILED', 'helper crashed'))]);
    const warnings: EngineError[] = [];
    const second = await w.analyzer.analyzeClip(request({ onWarning: (x) => warnings.push(x) }));
    expect(second.ok && second.value.masks.person).toBe('unavailable');
    expect(second.ok && second.value.transcript).toEqual(w.first.transcript);
    expect(warnings.map((x) => x.code)).toEqual(['MASK_FAILED']);
    const saved = await w.store.load({ id: w.first.id, dir: `${WORK}/${w.first.id}` });
    expect(saved.ok && saved.value.masks.person).toBe('unavailable');
    // Saved as unavailable: the next run neither re-masks nor warns.
    await w.analyzer.analyzeClip(request());
    expect(w.requests).toHaveLength(2);
  });

  it('returns ABORTED when the re-mask is cancelled, and leaves the cache as it was', async () => {
    const w = await cachedThenDeleted([err(engineError('ABORTED', 'cancelled'))]);
    const second = await w.analyzer.analyzeClip(request());
    expect(!second.ok && second.error.code).toBe('ABORTED');
    const saved = await w.store.load({ id: w.first.id, dir: `${WORK}/${w.first.id}` });
    expect(saved.ok && saved.value.masks.person).toBe('ready');
  });
});
