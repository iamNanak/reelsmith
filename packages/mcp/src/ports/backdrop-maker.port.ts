import type { EngineError, FrameRate, Result } from '@reelsmith/schema';
import type { ProgressFn } from './clip-analyzer.port.js';

/** A fixed length (paced script), or the voiceover's length plus quiet padding. */
export type BackdropLength =
  | { readonly kind: 'fixed'; readonly durationMs: number }
  | {
      readonly kind: 'voiceover';
      readonly path: string;
      readonly leadInMs: number;
      readonly tailMs: number;
    };

export interface BackdropRequest {
  /** Final path; the maker writes `<outPath>.part` and renames it when verified. */
  readonly outPath: string;
  /** `#rrggbb` colours, dark first. */
  readonly colors: readonly string[];
  readonly frameRate: FrameRate;
  readonly length: BackdropLength;
  /** STORY_TOO_LONG past this, before anything is encoded. */
  readonly maxDurationMs: number;
  readonly onProgress?: ProgressFn;
  readonly signal?: AbortSignal;
}

/** The finished no-footage clip a story's analysis points at. */
export interface Backdrop {
  readonly path: string;
  readonly durationMs: number;
  readonly frameRate: FrameRate;
  readonly width: number;
  readonly height: number;
}

/**
 * Story mode's picture: a moving colour backdrop with silence or the user's voiceover.
 * Shaped after `makeBackdrop` in @reelsmith/encode, wired in the container.
 */
export interface BackdropMaker {
  make(req: BackdropRequest): Promise<Result<Backdrop, EngineError>>;
}
