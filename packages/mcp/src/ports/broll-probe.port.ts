import type { EngineError, Result } from '@reelsmith/schema';

/** What the engine knows about one B-roll file; the same shape as render's `BrollMedia`. */
export interface BrollMedia {
  readonly kind: 'image' | 'video';
  /** Decodable: the file itself, or the cached PNG of a HEIC picture. */
  readonly path: string;
  readonly width: number;
  readonly height: number;
  /** Video only. */
  readonly durationMs?: number;
  /** Video only: frames per second. */
  readonly fps?: { readonly num: number; readonly den: number };
  /** A GIF, WebP or APNG with more than one frame. */
  readonly animated?: true;
  /** HLG or PQ transfer. */
  readonly hdr?: true;
}

/** B-roll facts by B-roll id (render's `BrollMediaMap`). */
export type BrollMediaMap = Readonly<Record<string, BrollMedia>>;

/** One file to probe: its real path and the facts that tell a changed file apart. */
export interface BrollProbeRequest {
  readonly path: string;
  readonly sizeBytes: number;
  readonly mtimeMs: number;
  /** The render's cancel signal: a probe or HEIC conversion stops with ABORTED. */
  readonly signal?: AbortSignal;
}

/**
 * Shaped after `probeBroll` in @reelsmith/encode (decision 0014). Codes: BROLL_UNSUPPORTED
 * (not a picture or video it can read), BROLL_HEIC_UNSUPPORTED (HEIC off macOS), ABORTED.
 */
export interface BrollProbe {
  probe(req: BrollProbeRequest): Promise<Result<BrollMedia, EngineError>>;
}
