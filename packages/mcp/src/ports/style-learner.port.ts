import type { PlanIssue, Result, StyleProfile } from '@reelsmith/schema';

/** What one reel contributed to a learned style (clone's `ReelSummary`). */
export interface LearnedReel {
  readonly path: string;
  readonly durationMs: number;
  readonly cuts: number;
  readonly cutsPerMinute: number;
  readonly captionFrames: number;
  readonly bpm?: number;
}

export interface LearnedStyleResult {
  readonly profile: StyleProfile;
  readonly warnings: readonly PlanIssue[];
  readonly reels: readonly LearnedReel[];
}

export interface LearnStyleRequest {
  /** 3–5 local reels, already resolved to real paths. Nothing is ever downloaded. */
  readonly files: readonly string[];
  readonly name: string;
  readonly id: string;
  readonly signal?: AbortSignal;
}

/**
 * Shaped after `createCloner(deps).learnStyle` in @reelsmith/clone. Failure is a list of
 * fixable issues (a file that cannot be read, too few reels, a missing ffmpeg).
 */
export interface StyleLearner {
  learn(req: LearnStyleRequest): Promise<Result<LearnedStyleResult, readonly PlanIssue[]>>;
}
