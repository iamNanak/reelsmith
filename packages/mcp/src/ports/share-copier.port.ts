import type { EngineError, PlanIssue, Result } from '@reelsmith/schema';
import type { ProgressFn } from './clip-analyzer.port.js';

export interface ShareCopyRequest {
  /** The finished, verified reel. */
  readonly reelPath: string;
  /** Where the copy goes; `<sharePath>.part` is written first. */
  readonly sharePath: string;
  readonly onProgress?: ProgressFn;
  readonly signal?: AbortSignal;
}

/**
 * The reel is small enough to share as is, a copy under 28 MB was made, or none was (with a
 * warning saying why).
 */
export type ShareOutcome =
  | { readonly kind: 'not-needed' }
  | { readonly kind: 'made'; readonly path: string }
  | { readonly kind: 'skipped'; readonly issue: PlanIssue };

/** A copy of a reel small enough for chat apps and mail. Only a cancel is an error (ABORTED). */
export interface ShareCopier {
  make(req: ShareCopyRequest): Promise<Result<ShareOutcome, EngineError>>;
}
