import type { Analysis, EditPlan, Timeline } from '@reelsmith/schema';

/** How hard the auto-motion pass moves the camera: `normal` unless the user asks. */
export const MOTION_INTENSITIES = ['subtle', 'normal', 'punchy'] as const;
export type MotionIntensity = (typeof MOTION_INTENSITIES)[number];

type BaseKind = 'punch-in' | 'zoom';

/** How much motion each intensity adds. Scales stay inside the plan's accent ranges. */
export interface MotionProfile {
  /** A base move on every Nth beat (about 4–6 s of speech each). */
  readonly baseEvery: number;
  /** Base kinds in turn, beat by beat. */
  readonly baseKinds: readonly BaseKind[];
  readonly baseScale: Readonly<Record<BaseKind, number>>;
  /** Accents this pass may add (the plan allows three in all). */
  readonly accents: number;
  readonly punchScale: number;
  readonly hitScale: number;
  /** Least time between two accents in the reel. */
  readonly accentGapMs: number;
  /** Least time between two sound effects in the reel. */
  readonly sfxGapMs: number;
  readonly sfxGainDb: number;
  /** A whoosh on featured cards too, not only on the hook and hard cuts. */
  readonly featuredSfx: boolean;
}

export const MOTION_PROFILES: Readonly<Record<MotionIntensity, MotionProfile>> = {
  subtle: {
    baseEvery: 2,
    baseKinds: ['zoom'],
    baseScale: { 'punch-in': 1.08, zoom: 1.08 },
    accents: 1,
    punchScale: 1.03,
    hitScale: 1.04,
    accentGapMs: 6000,
    sfxGapMs: 12_000,
    sfxGainDb: -20,
    featuredSfx: false,
  },
  normal: {
    baseEvery: 1,
    baseKinds: ['punch-in', 'zoom'],
    baseScale: { 'punch-in': 1.12, zoom: 1.15 },
    accents: 3,
    punchScale: 1.04,
    hitScale: 1.06,
    accentGapMs: 4000,
    sfxGapMs: 9000,
    sfxGainDb: -16,
    featuredSfx: true,
  },
  punchy: {
    baseEvery: 1,
    baseKinds: ['punch-in', 'zoom'],
    baseScale: { 'punch-in': 1.18, zoom: 1.22 },
    accents: 3,
    punchScale: 1.06,
    hitScale: 1.1,
    accentGapMs: 3000,
    sfxGapMs: 5000,
    sfxGainDb: -13,
    featuredSfx: true,
  },
};

/** What the pass reads: the plan without its earlier auto items, and its output timeline. */
export interface MotionContext {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly timeline: Timeline;
  readonly profile: MotionProfile;
}
