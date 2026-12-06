import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfmpegAudioExtractor } from '../../src/adapters/ffmpeg.adapter.js';
import { createNodeProcessRunner } from '../../src/adapters/node-process.adapter.js';
import { createWhisperTranscriber, createWhisperVad } from '../../src/adapters/whisper.adapter.js';
import { tokensToWords } from '../../src/domain/tokens-to-words.js';
import { transcriberContract, vadContract } from '../contract/speech.contract.js';
import { bin, clip, model } from './env.js';

const english = clip('talking-head-01', 'webm');
const hindi = clip('hinglish-hindi-01', 'webm');
const base = model('ggml-base.bin');
const vadModel = model('ggml-silero-v6.2.0.bin');
const ready =
  bin.ffmpeg !== undefined &&
  bin.whisperCli !== undefined &&
  bin.vadTool !== undefined &&
  english !== undefined &&
  base !== undefined &&
  vadModel !== undefined;

const runner = createNodeProcessRunner();
const whisperDeps = { runner, whisperCli: bin.whisperCli ?? '', vadTool: bin.vadTool ?? '' };
let work = '';

async function wavOf(input: string, name: string): Promise<string> {
  const output = join(work, name);
  const extractor = createFfmpegAudioExtractor({ runner, ffmpeg: bin.ffmpeg ?? 'ffmpeg' });
  const result = await extractor.extract({ input, output });
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return output;
}

let englishWav = '';
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'reelsmith-whisper-'));
  if (ready) {
    englishWav = await wavOf(english, 'english.wav');
  }
});
afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

const speechPaths = (modelPath: string) => ({
  get wav() {
    return englishWav;
  },
  modelPath,
  missingModel: '/nope/ggml-missing.bin',
});

describe.skipIf(!ready)('whisper-cli Transcriber (real)', () => {
  transcriberContract(() => createWhisperTranscriber(whisperDeps), speechPaths(base ?? ''));

  it('returns DTW times when asked (needs flash attention off)', async () => {
    const result = await createWhisperTranscriber(whisperDeps).transcribe({
      wavPath: englishWav,
      modelPath: base ?? '',
      language: 'en',
      dtwPreset: 'base',
    });
    expect(result.ok).toBe(true);
    const timed = result.ok ? result.value.tokens.filter((t) => t.dtwMs !== undefined) : [];
    expect(timed.length).toBeGreaterThan(50);
  });

  it.skipIf(hindi === undefined)('decodes Hindi to words without U+FFFD', async () => {
    const wav = await wavOf(hindi ?? '', 'hindi.wav');
    const result = await createWhisperTranscriber(whisperDeps).transcribe({
      wavPath: wav,
      modelPath: base ?? '',
      language: 'auto',
    });
    expect(result.ok && result.value.language).toBe('hi');
    const words = result.ok ? tokensToWords(result.value.tokens) : [];
    expect(words.length).toBeGreaterThan(0);
    expect(words.some((word) => word.text.includes('�'))).toBe(false);
  });
});

describe.skipIf(!ready)('whisper-vad-speech-segments VoiceActivityDetector (real)', () => {
  vadContract(() => createWhisperVad(whisperDeps), speechPaths(vadModel ?? ''));
});
