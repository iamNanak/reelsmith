// The fakes must honour the same contracts as the real adapters.
import { AnalysisSchema } from '@reelsmith/schema';
import { describe } from 'vitest';
import { createFakeMedia, type FakeClip } from '../../src/adapters/fake-media.adapter.js';
import { createFakeSpeech } from '../../src/adapters/fake-speech.adapter.js';
import { createMemoryAnalysisStore, createNoopMasker } from '../../src/adapters/support.adapter.js';
import {
  audioExtractorContract,
  fileInspectorContract,
  mediaProbeContract,
  stillExtractorContract,
} from './media.contract.js';
import { transcriberContract, vadContract } from './speech.contract.js';
import { analysisStoreContract, maskerContract } from './support.contract.js';

const clip: FakeClip = {
  facts: {
    durationMs: 8000,
    width: 1080,
    height: 1920,
    rotation: 0,
    avgFrameRate: { num: 30, den: 1 },
    hasAudio: true,
    transfer: 'sdr',
    streamColour: { height: 1920 },
    videoCodec: 'h264',
    containerFormat: 'mov',
  },
  file: { sizeBytes: 1000, sha256: 'b'.repeat(64) },
};

const paths = { good: '/clips/take1.mov', missing: '/clips/nope.mov' };
const media = () => createFakeMedia({ [paths.good]: clip });
const encode = (text: string) => new TextEncoder().encode(text);
const speech = () =>
  createFakeSpeech({
    transcript: {
      language: 'en',
      tokens: [
        { bytes: encode(' Hello'), startMs: 100, endMs: 400, p: 0.9 },
        { bytes: encode(' there'), startMs: 450, endMs: 800, p: 0.9 },
      ],
    },
    speech: [{ startMs: 80, endMs: 820 }],
    models: ['/models/ggml-base.bin'],
  });
const speechPaths = {
  wav: '/work/audio.wav',
  modelPath: '/models/ggml-base.bin',
  missingModel: '/models/none.bin',
};

describe('fake MediaProbe', () => {
  mediaProbeContract(() => media().probe, paths);
});
describe('fake FileInspector', () => {
  fileInspectorContract(() => media().inspector, paths);
});
describe('fake AudioExtractor', () => {
  const shared = media();
  audioExtractorContract(() => shared.audio, {
    ...paths,
    output: '/work/audio.wav',
    written: (path) => Promise.resolve(shared.written.has(path)),
  });
});
describe('fake StillExtractor', () => {
  stillExtractorContract(() => media().stills, { ...paths, outDir: '/work/stills' });
});
describe('fake Transcriber', () => {
  transcriberContract(() => speech().transcriber, speechPaths);
});
describe('fake VoiceActivityDetector', () => {
  vadContract(() => speech().vad, speechPaths);
});
const analysis = AnalysisSchema.parse({
  version: 1,
  id: 'an-0001',
  createdAt: '2026-12-07T10:00:00Z',
  media: {
    path: paths.good,
    sha256: clip.file.sha256,
    sizeBytes: 1000,
    durationMs: 8000,
    width: 1080,
    height: 1920,
    rotation: 0,
    fps: 30,
    frameRate: { num: 30, den: 1 },
    isVfr: false,
    hasAudio: true,
    colour: { transfer: 'sdr' },
  },
  transcript: { language: 'en', model: 'whisper-base', words: [] },
  speech: [],
  suggestedCuts: [],
  stills: [],
  masks: { person: 'unavailable' },
});
describe('memory AnalysisStore', () => {
  analysisStoreContract(createMemoryAnalysisStore, { dir: () => '/work', analysis });
});
describe('NoopMasker', () => {
  maskerContract(createNoopMasker, { input: paths.good, outDir: '/work', media: analysis.media });
});
