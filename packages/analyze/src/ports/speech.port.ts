import type { EngineError, Result, TimeRange } from '@reelsmith/schema';
import type { RawToken } from '../domain/tokens-to-words.js';

export interface TranscribeRequest {
  readonly wavPath: string;
  readonly modelPath: string;
  /** Whisper language code or 'auto'. */
  readonly language: string;
  /** whisper-cli DTW preset (e.g. 'base.en'); word timing from cross-attention when set. */
  readonly dtwPreset?: string;
  /** Initial prompt, e.g. "Umm, uh," to coax whisper into writing fillers. */
  readonly prompt?: string;
  /**
   * Text tokens whisper carries from one 30 s window to the next (whisper-cli `-mc`); 0 stops a
   * hallucination ("[NON-ENGLISH SPEECH]" after a Hindi stretch) repeating for minutes.
   */
  readonly maxContext?: number;
  readonly signal?: AbortSignal;
}

export interface RawTranscript {
  /** Language whisper used or detected, e.g. "en" or "hi". */
  readonly language: string;
  /** Every token in time order, special tokens included. */
  readonly tokens: readonly RawToken[];
}

/** Speech to timed tokens (whisper.cpp). */
export interface Transcriber {
  transcribe(req: TranscribeRequest): Promise<Result<RawTranscript, EngineError>>;
}

/** Finds stretches of speech (Silero VAD). */
export interface VoiceActivityDetector {
  /** Sorted, non-overlapping speech ranges in ms. */
  detect(req: {
    wavPath: string;
    modelPath: string;
    signal?: AbortSignal;
  }): Promise<Result<TimeRange[], EngineError>>;
}
