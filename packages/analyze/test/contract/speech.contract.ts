// Shared behaviour for Transcriber and VoiceActivityDetector (fakes and real adapters).
import { expect, it } from 'vitest';
import type { Transcriber, VoiceActivityDetector } from '../../src/ports/speech.port.js';

export interface SpeechPaths {
  /** 16 kHz mono wav with speech. */
  readonly wav: string;
  readonly modelPath: string;
  readonly missingModel: string;
}

export function transcriberContract(make: () => Transcriber, paths: SpeechPaths): void {
  it('returns a language and tokens in time order', async () => {
    const result = await make().transcribe({
      wavPath: paths.wav,
      modelPath: paths.modelPath,
      language: 'auto',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.language.length).toBeGreaterThanOrEqual(2);
      expect(result.value.tokens.length).toBeGreaterThan(0);
      result.value.tokens.forEach((token, k) => {
        expect(token.endMs).toBeGreaterThanOrEqual(token.startMs);
        expect(token.startMs).toBeGreaterThanOrEqual(result.value.tokens[k - 1]?.startMs ?? 0);
      });
    }
  });

  it('reports a missing model as MODEL_MISSING', async () => {
    const result = await make().transcribe({
      wavPath: paths.wav,
      modelPath: paths.missingModel,
      language: 'auto',
    });
    expect(!result.ok && result.error.code).toBe('MODEL_MISSING');
  });

  it('stops with ABORTED when the signal is already aborted', async () => {
    const result = await make().transcribe({
      wavPath: paths.wav,
      modelPath: paths.modelPath,
      language: 'auto',
      signal: AbortSignal.abort(),
    });
    expect(!result.ok && result.error.code).toBe('ABORTED');
  });
}

export function vadContract(make: () => VoiceActivityDetector, paths: SpeechPaths): void {
  it('returns sorted, non-overlapping speech ranges', async () => {
    const result = await make().detect({ wavPath: paths.wav, modelPath: paths.modelPath });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.length).toBeGreaterThan(0);
      result.value.forEach((range, k) => {
        expect(range.endMs).toBeGreaterThan(range.startMs);
        expect(range.startMs).toBeGreaterThanOrEqual(result.value[k - 1]?.endMs ?? 0);
      });
    }
  });

  it('reports a missing model as MODEL_MISSING', async () => {
    const result = await make().detect({ wavPath: paths.wav, modelPath: paths.missingModel });
    expect(!result.ok && result.error.code).toBe('MODEL_MISSING');
  });
}
