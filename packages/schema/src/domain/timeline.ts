import type { TimeRange } from './time.js';

/** A kept stretch of the source clip and where it starts in the output video. */
export interface TimelineSegment {
  readonly sourceStartMs: number;
  readonly sourceEndMs: number;
  readonly outputStartMs: number;
}

/** A transcript word that survives the cuts, with its source and output timing. */
export interface TimelineWord {
  readonly i: number;
  readonly text: string;
  readonly emphasis: boolean;
  readonly source: TimeRange;
  readonly output: TimeRange;
  /**
   * Set when a `captions.replace` rule spans several words: this word belongs to the span that
   * starts at word `joinedTo`, whose text shows the whole replacement. It is not shown on its own.
   */
  readonly joinedTo?: number;
}

/** The OUTPUT timeline derived from a plan's cuts. Built only by buildTimeline. */
export interface Timeline {
  readonly durationMs: number;
  readonly segments: readonly TimelineSegment[];
  readonly words: readonly TimelineWord[];
}
