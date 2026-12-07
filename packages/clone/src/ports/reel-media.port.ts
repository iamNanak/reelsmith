// What clone needs from a media toolkit (FFmpeg in production, fakes in unit tests). Every
// method reads one local file and never writes next to it. Expected failures come back as
// EngineError codes: CLIP_NOT_FOUND, CLIP_NO_VIDEO, INPUT_CORRUPT, TOOL_MISSING, ABORTED.
import type { EngineError, Result } from '@reelsmith/schema';
import type { SceneScore } from '../domain/cut-detect.js';
import type { Pcm } from '../domain/tempo.js';
import type { GrayFrame } from '../domain/text-bands.js';
import type { ReelFacts } from '../domain/media-output.js';

interface FileRequest {
  readonly path: string;
  readonly signal?: AbortSignal;
}

export type { ReelFacts };

export interface ReelProbe {
  probe(request: FileRequest): Promise<Result<ReelFacts, EngineError>>;
}

/** One scene-change score per decoded video frame, in display order. */
export interface SceneScorer {
  score(request: FileRequest): Promise<Result<SceneScore[], EngineError>>;
}

export interface FrameSampleRequest extends FileRequest {
  /** One frame every this many ms, from the start. */
  readonly everyMs: number;
  /** Every frame is scaled to exactly this size, upright (rotation applied). */
  readonly width: number;
  readonly height: number;
}

export interface FrameSampler {
  sample(request: FrameSampleRequest): Promise<Result<GrayFrame[], EngineError>>;
}

export interface AudioDecodeRequest extends FileRequest {
  readonly sampleRate: number;
  /** Decode at most this much from the start. */
  readonly maxMs: number;
}

/** The first audio stream as mono float PCM. */
export interface AudioDecoder {
  decode(request: AudioDecodeRequest): Promise<Result<Pcm, EngineError>>;
}
