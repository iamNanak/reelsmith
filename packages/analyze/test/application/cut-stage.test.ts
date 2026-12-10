import { engineError, err, ok, type TimeRange, type TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type AnalyzeDeps } from '../../src/application/analyze-deps.js';
import { cutStage, type CutStageInput } from '../../src/application/cut-stage.js';
import type { Pcm } from '../../src/domain/pcm.js';
import type { PcmFiles } from '../../src/ports/media.port.js';
import type { RawTranscript, Transcriber } from '../../src/ports/speech.port.js';

const RATE = 16_000;
const DURATION = 6000;

/** A loud square wave inside the voiced ranges, silence elsewhere. */
function pcmWith(voiced: readonly TimeRange[]): Pcm {
  const samples = new Int16Array((DURATION * RATE) / 1000);
  for (const { startMs, endMs } of voiced) {
    for (let k = (startMs * RATE) / 1000; k < (endMs * RATE) / 1000; k++) {
      samples[k] = k % 2 === 0 ? 8000 : -8000;
    }
  }
  return { sampleRate: RATE, samples };
}

function word(i: number, text: string, [startMs, endMs]: [number, number]): TranscriptWord {
  return { i, text, range: { startMs, endMs }, confidence: 0.9, filler: false };
}

// Whole-file whisper heard one clean sentence; the speaker said "the one who" twice.
const WORDS = [
  word(0, 'Hi', [300, 700]),
  word(1, 'the', [1500, 1650]),
  word(2, 'one', [1700, 1900]),
  word(3, 'who', [1950, 2100]),
  word(4, "doesn't", [2900, 3200]),
  word(5, 'feel', [3250, 3500]),
  word(6, 'it.', [3550, 3800]),
  word(7, 'Bye.', [4500, 5000]),
];
const VOICED = [
  { startMs: 300, endMs: 700 },
  { startMs: 1500, endMs: 2100 },
  { startMs: 2400, endMs: 3800 },
  { startMs: 4500, endMs: 5000 },
];
const HEARD = ['Hi', 'the one who', 'the one who doesnt feel it', 'Bye'];

function transcript(text: string): RawTranscript {
  const encoder = new TextEncoder();
  const tokens = text.split(' ').map((t, k) => ({
    bytes: encoder.encode(` ${t}`),
    startMs: 50 + k * 200,
    endMs: 230 + k * 200,
    p: 0.9,
  }));
  return { language: 'en', tokens };
}

interface Fakes {
  readonly removed: string[];
  readonly heard: string[];
  readonly files: PcmFiles;
  readonly transcriber: Transcriber;
}

function fakes(options: { fail?: 'TRANSCRIBE_FAILED' | 'ABORTED' } = {}): Fakes {
  const removed: string[] = [];
  const heard = [...HEARD];
  const files: PcmFiles = {
    read: () => Promise.resolve(ok(pcmWith(VOICED))),
    write: () => Promise.resolve(ok(undefined)),
    remove: ({ path }) => {
      removed.push(path);
      return Promise.resolve();
    },
  };
  const transcriber: Transcriber = {
    transcribe: () =>
      Promise.resolve(
        options.fail === undefined
          ? ok(transcript(heard.shift() ?? 'nothing here'))
          : err(engineError(options.fail, 'whisper-cli failed.')),
      ),
  };
  return { removed, heard, files, transcriber };
}

function input(f: Fakes, warnings: unknown[] = []): CutStageInput {
  return {
    deps: { pcm: f.files, transcriber: f.transcriber } as unknown as AnalyzeDeps,
    settings: DEFAULT_SETTINGS,
    words: WORDS,
    deadAir: [],
    durationMs: DURATION,
    language: 'en',
    audio: { wavPath: '/w/audio.wav', whisper: { id: 'whisper-base.en', path: '/m/base.bin' } },
    dir: '/w',
    onWarning: (w) => warnings.push(w),
  };
}

describe('cutStage', () => {
  it('cuts a hidden restart found by re-transcribing the parts, and cleans up', async () => {
    const f = fakes();
    const result = await cutStage(input(f));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const retake = result.value.cuts.find((cut) => cut.reason === 'retake');
    // From after "Hi" to 120 ms before the restart's voice at 2400 ms.
    expect(retake?.range).toEqual({ startMs: 890, endMs: 2270 });
    expect(result.value.notes.restarts.map((n) => n.kind)).toContain('restart');
    expect(result.value.notes.voiceThresholdDb).toBe(-37);
    expect(f.removed).toEqual(['/w/restart-part.wav']);
  });

  it('skips the check with a warning when whisper fails, and still sets edges', async () => {
    const warnings: unknown[] = [];
    const result = await cutStage(input(fakes({ fail: 'TRANSCRIBE_FAILED' }), warnings));
    expect(result.ok && result.value.notes.restartCheckSkipped).toBe('whisper-cli failed.');
    expect(warnings).toHaveLength(1);
  });

  it('fails only when cancelled', async () => {
    const result = await cutStage(input(fakes({ fail: 'ABORTED' })));
    expect(!result.ok && result.error.code).toBe('ABORTED');
  });

  it('offers a pace cut for a long pause inside kept speech', async () => {
    const result = await cutStage(input(fakes()));
    // The 0.7 s pause before "Bye" keeps 110 ms after the voice and 70 ms before it.
    expect(result.ok && result.value.notes.tighten).toEqual([
      { id: 'tighten-1', range: { startMs: 3920, endMs: 4420 }, reason: 'dead-air' },
    ]);
  });

  it('without the audio, gives the transcript cuts and take notes only', async () => {
    const plain = { ...input(fakes()), deps: {} as AnalyzeDeps };
    const result = await cutStage(plain);
    expect(result.ok && result.value.notes.voiceThresholdDb).toBeUndefined();
    expect(result.ok && result.value.cuts.some((cut) => cut.reason === 'retake')).toBe(false);
  });
});
