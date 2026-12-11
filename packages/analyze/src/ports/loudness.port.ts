import type { EngineError, Result } from '@reelsmith/schema';
import type { LoudnessFile } from '../domain/loudness.js';

/** Decodes a file's audio and measures its loudness per step (ffmpeg). */
export interface LoudnessDecoder {
  /** dBFS per LOUDNESS_STEP_MS from time 0. CLIP_NOT_FOUND, TOOL_MISSING, INPUT_CORRUPT, ABORTED. */
  decode(req: { input: string; signal?: AbortSignal }): Promise<Result<number[], EngineError>>;
}

/** loudness.json in an analysis folder, and the analysis's own audio when it kept one. */
export interface LoudnessStore {
  /** Undefined when missing, unreadable or of an older LOUDNESS_VERSION. */
  load(dir: string): Promise<LoudnessFile | undefined>;
  save(dir: string, file: LoudnessFile): Promise<void>;
  /** The analysis's 16 kHz audio.wav when it is there (short sources keep it), else undefined. */
  analysisAudio(dir: string): Promise<string | undefined>;
}
