import type { EngineError, Result, TimeRange } from '@reelsmith/schema';
import type { Pcm } from '../domain/pcm.js';
import type { ProbeFacts } from '../domain/probe.js';

/** Reads container and stream facts (ffprobe). */
export interface MediaProbe {
  /** CLIP_NOT_FOUND, CLIP_NO_VIDEO, INPUT_CORRUPT, TOOL_MISSING or ABORTED on failure. */
  probe(req: { path: string; signal?: AbortSignal }): Promise<Result<ProbeFacts, EngineError>>;
}

export interface FileFacts {
  readonly sizeBytes: number;
  /** Lowercase hex. */
  readonly sha256: string;
}

/** File size and content hash (the hash keys the analysis id). */
export interface FileInspector {
  /** CLIP_NOT_FOUND when the path is missing or not a file. */
  inspect(req: { path: string; signal?: AbortSignal }): Promise<Result<FileFacts, EngineError>>;
  /** True when a regular file is at `path`. Cheap: reads no content (e.g. the cached mask). */
  exists(req: { path: string }): Promise<boolean>;
}

interface ExtractAudioRequest {
  readonly input: string;
  /** Written as 16 kHz mono signed 16-bit WAV, the format whisper.cpp expects. */
  readonly output: string;
  /** Only this part of the source (one chunk of a long source); the WAV starts at 0. */
  readonly range?: TimeRange;
  readonly signal?: AbortSignal;
}

export interface AudioExtractor {
  extract(req: ExtractAudioRequest): Promise<Result<void, EngineError>>;
}

export interface Still {
  readonly atMs: number;
  /** Absolute path of a JPEG. */
  readonly path: string;
}

interface ExtractStillsRequest {
  readonly input: string;
  readonly atMs: readonly number[];
  readonly outDir: string;
  readonly signal?: AbortSignal;
}

/** Grabs one upright JPEG per time. */
export interface StillExtractor {
  extract(req: ExtractStillsRequest): Promise<Result<Still[], EngineError>>;
}

/** Reads and writes the 16-bit mono WAV files analyze works on. */
export interface PcmFiles {
  /** TRANSCRIBE_FAILED when the file is missing or not 16-bit mono PCM. */
  read(req: { path: string }): Promise<Result<Pcm, EngineError>>;
  write(req: { path: string; pcm: Pcm }): Promise<Result<void, EngineError>>;
  remove(req: { path: string }): Promise<void>;
}
