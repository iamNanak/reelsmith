import { TALKING_HEAD_LIMITS } from './limit-kit.js';

/**
 * How often B-roll cuts in. The numbers come from two published b-roll practices (a measured
 * taste profile of fast-cut explainers, ~20–50% coverage and ~2–4 s beats, and a talking-head
 * rhythm check: covers 3–8 s, no speaker-only stretch past ~8 s), tightened for 9:16 reels.
 * Calm and reel stay within the talking-head limits (limit-kit.ts); dense and documentary go
 * past them, documentary by putting the speaker on stages between full-screen pictures.
 */
export interface Cadence {
  /** Speaker only for this long at the start: the viewer meets the person first. */
  readonly hookMs: number;
  /** Speaker only for the last line (the call to action) when it starts this close to the end. */
  readonly closeMs: number;
  /** A speaker-only stretch longer than this gets an overlay or a warning. */
  readonly maxSpeakerMs: number;
  readonly coverMinMs: number;
  readonly coverMaxMs: number;
  readonly overlayMaxMs: number;
  /** Less speaker than this between two scenes reads as a flicker: they meet or one goes. */
  readonly minSpeakerMs: number;
  /** Share of the reel under B-roll the director aims for (0–1). */
  readonly coverage: number;
  /** Most scenes in the reel (a talking head carries at most three inserts). */
  readonly maxScenes: number;
  /** Most of the reel under covers, which hide the speaker (0–1). */
  readonly maxCoverShare: number;
  /** Open on a split (a picture on top, the speaker below) when the first line has a thing to show. */
  readonly openerSplit: boolean;
  /** Documentary: lines are cut into beats no longer than this. */
  readonly beatMaxMs?: number;
  /** Documentary: the speaker shows on stages between pictures, which may meet back to back. */
  readonly stages?: boolean;
}

type CadencePreset = 'calm' | 'reel' | 'dense' | 'documentary';

const REEL: Cadence = {
  hookMs: 2_000,
  closeMs: 4_000,
  maxSpeakerMs: 7_000,
  coverMinMs: 2_500,
  coverMaxMs: 7_000,
  overlayMaxMs: 4_500,
  minSpeakerMs: 1_000,
  coverage: 0.4,
  maxScenes: TALKING_HEAD_LIMITS.maxInserts,
  maxCoverShare: TALKING_HEAD_LIMITS.maxFullScreenShare,
  openerSplit: false,
};

const CADENCE_PRESETS: Readonly<Record<CadencePreset, Cadence>> = {
  calm: { ...REEL, maxSpeakerMs: 9_000, coverage: 0.25 },
  reel: REEL,
  // Dense is asked for: it goes past the talking-head limits, which then warn.
  dense: {
    ...REEL,
    maxSpeakerMs: 5_000,
    coverage: 0.55,
    maxScenes: Number.POSITIVE_INFINITY,
    maxCoverShare: 1,
    openerSplit: true,
  },
  // Documentary: a new picture every 1.5–3 s, the plain frame only in short gaps (~10 %).
  documentary: {
    hookMs: 1_000,
    closeMs: 2_500,
    maxSpeakerMs: 3_000,
    coverMinMs: 1_200,
    coverMaxMs: 3_500,
    overlayMaxMs: 3_500,
    minSpeakerMs: 0,
    coverage: 0.88,
    maxScenes: Number.POSITIVE_INFINITY,
    maxCoverShare: 1,
    // Its own hook split opens the reel (director-stages.ts).
    openerSplit: false,
    beatMaxMs: 3_000,
    stages: true,
  },
};

export type CadenceInput = CadencePreset | Partial<Cadence> | undefined;

/** A preset, or the reel preset with the given numbers changed. */
export function resolveCadence(input: CadenceInput): Cadence {
  if (input === undefined) return REEL;
  if (typeof input === 'string') return CADENCE_PRESETS[input];
  return { ...REEL, ...input };
}

/** The cadence with the plan's own visuals already counted against its scene limit. */
export function cadenceLeft(cadence: Cadence, existingVisuals: number): Cadence {
  return { ...cadence, maxScenes: Math.max(0, cadence.maxScenes - existingVisuals) };
}
