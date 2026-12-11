import type { FaceBox, TimeRange } from '@reelsmith/schema';

/** One face-track sample; no box means no face was seen in that frame. */
export interface FaceSample {
  readonly atMs: number;
  readonly box?: FaceBox | undefined;
}

/** What the picture is known to do; an absent field is UNKNOWN, never assumed lively. */
export interface VisualSignals {
  /** The source's shots (hard cuts between them); absent when no shot scan ran. */
  readonly shots?: readonly TimeRange[] | undefined;
  /** The source's face track; absent when analyze made none (long sources). */
  readonly faces?: readonly FaceSample[] | undefined;
}
