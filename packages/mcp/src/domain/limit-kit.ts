// Numbers from kurbaitaev/ghost-editor (MIT); the notice is in talking-head-limits.ts.
import type {
  Analysis,
  EditPlan,
  FaceTrack,
  PlanIssue,
  TimeRange,
  Timeline,
} from '@reelsmith/schema';
import { CUTAWAY_LAYOUTS, overlapMs, type VisualWindow } from './reel-windows.js';

/** Restraint for a talking-head reel. Every number can be changed by the caller. */
export interface TalkingHeadLimits {
  /** Share of the reel with the speaker's face on screen. */
  readonly minFaceShare: number;
  /** Share of the reel under full-screen visuals (B-roll). */
  readonly maxFullScreenShare: number;
  readonly maxInserts: number;
  /** Punch-ins and punch/hit accents ("per-cut zooms annoying"). */
  readonly maxPunchIns: number;
  /** Face on screen between two cutaways. */
  readonly minFaceBetweenMs: number;
  /** Nothing covers the speaker in the hook. */
  readonly hookMs: number;
  /** A look-away is real (worth covering) past this long… */
  readonly lookAwayMs: number;
  /** …or past this head turn. */
  readonly lookAwayDeg: number;
}

export const TALKING_HEAD_LIMITS: TalkingHeadLimits = {
  minFaceShare: 0.65,
  maxFullScreenShare: 0.25,
  maxInserts: 3,
  maxPunchIns: 3,
  minFaceBetweenMs: 2000,
  hookMs: 1000,
  lookAwayMs: 500,
  lookAwayDeg: 12,
};

export interface TalkingHeadFacts {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** Without one the face counts as on screen whenever no visual covers it. */
  readonly faceTrack?: FaceTrack;
  readonly limits?: Partial<TalkingHeadLimits>;
  /**
   * Visuals (by index) drawn full-screen although their layout says otherwise: a face-circle
   * that falls back on some canvas (face-circle-fallback.ts). They count as full-screen.
   */
  readonly fullScreen?: ReadonlySet<number>;
}

export interface LimitContext extends TalkingHeadFacts {
  readonly limits: TalkingHeadLimits;
  readonly timeline: Timeline;
  readonly windows: readonly VisualWindow[];
}

export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

export function coveredBy(range: TimeRange, windows: readonly VisualWindow[]): boolean {
  const hidden = windows
    .filter((w) => CUTAWAY_LAYOUTS.has(w.layout))
    .reduce((sum, w) => sum + overlapMs(range, w.range), 0);
  return hidden >= 0.8 * (range.endMs - range.startMs);
}

export function warn(at: { code: string; path: string }, message: string, hint: string): PlanIssue {
  return { severity: 'warning', ...at, message, hint };
}
