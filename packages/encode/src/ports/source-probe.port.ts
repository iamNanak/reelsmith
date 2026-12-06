import type { EngineError, Result } from '@reelsmith/schema';
import type { ProbeFacts } from '../domain/probe-facts.js';

/** Describes a media file (the source clip, a music track, or an encoded reel). */
export interface SourceProbe {
  probe(path: string, signal?: AbortSignal): Promise<Result<ProbeFacts, EngineError>>;
}
