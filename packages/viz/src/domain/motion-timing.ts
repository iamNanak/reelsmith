import type { Easing } from './easing.js';

/**
 * The engine's one motion rhythm: durations, easings, stagger and overshoot for every
 * code-driven motion (caption words, emoji pops, data visuals, the built-in B-roll fade), per
 * intensity. Pure data. `normal` is the engine's look as it has always rendered; `subtle` is
 * slower with no overshoot, `punchy` faster and sharper.
 *
 * Rules (from iart-ai/motion-skills `animation-principles`, MIT, (c) 2026 iart.ai): enter on an
 * ease-out, exit on an ease-in, exits faster than entrances, list stagger 40–100 ms with the
 * whole group in place within STAGGER_CAP_MS, linear only for loops, and the 1/3 rule: nothing
 * travels more than MAX_TRAVEL_SHARE of the frame in one move.
 *
 * Cue cards and the hook card are designer Lottie templates: their rows are the targets a
 * designer times their markers to (docs/styles/hero-title-3d-brief.md); the engine never
 * animates them.
 */
export const MOTION_INTENSITIES = ['subtle', 'normal', 'punchy'] as const;
export type MotionIntensity = (typeof MOTION_INTENSITIES)[number];
export const DEFAULT_MOTION_INTENSITY: MotionIntensity = 'normal';

/** Longest a staggered group may take from its first item starting to its last. */
export const STAGGER_CAP_MS = 700;
/** Share of the frame's height or width one move may travel without a scale or fade. */
export const MAX_TRAVEL_SHARE = 1 / 3;

/** The named curves. The ease-out family enters, the ease-in family exits. */
export const EASINGS = {
  enterSoft: { kind: 'quad-out' },
  enter: { kind: 'cubic-out' },
  /** easeOutExpo, a decisive "premium" arrival. */
  enterSharp: { kind: 'bezier', points: [0.16, 1, 0.3, 1] },
  exit: { kind: 'cubic-in' },
  /** easeInExpo, a fast vanish. */
  exitSharp: { kind: 'bezier', points: [0.7, 0, 0.84, 0] },
  /** Material's standard curve: the built-in B-roll fade. */
  standard: { kind: 'bezier', points: [0.4, 0, 0.2, 1] },
  /** Ease-in-out: a popped caption word settling back. */
  settle: { kind: 'quad-in-out' },
  linear: { kind: 'linear' },
} as const satisfies Record<string, Easing>;

/** What every row has. `outMs` 0: it does not fade out on its own (a cut or page change ends it). */
export interface ElementTiming {
  readonly inMs: number;
  readonly outMs: number;
  readonly enter: Easing;
  readonly exit: Easing;
  /** Between siblings that enter one after another; 0 for a single element. */
  readonly staggerMs: number;
  /** `lottie`: a designer template times itself to this row; the engine does not read it. */
  readonly drawnBy: 'engine' | 'lottie';
}

export interface CaptionWordTiming extends ElementTiming {
  /** A popped word is largest at this share of its pop. */
  readonly popPeakAt: number;
  readonly popGrow: Easing;
  readonly popSettle: Easing;
}

export interface EmojiPopTiming extends ElementTiming {
  /** From pop-in to gone, when nothing follows sooner. */
  readonly lifeMs: number;
  /** The grow, with its overshoot; the fade-in takes the first half of `inMs` on `enter`. */
  readonly grow: Easing;
  readonly startScale: number;
  /** How much it shrinks while it fades out. */
  readonly exitShrink: number;
}

export interface OverlayTiming extends ElementTiming {
  /** It starts entering this long before its first word, so it is in place on time. */
  readonly leadMs: number;
  /** It stays this long after its last word when nothing follows it. */
  readonly holdMs: number;
  /** One list item (a step) ticking in. */
  readonly itemInMs: number;
}

/** B-roll transitions are CSS curves by contract (broll.json `easing`). */
type BezierEasing = Extract<Easing, { readonly kind: 'bezier' }>;

export interface BrollEntranceTiming extends ElementTiming {
  readonly enter: BezierEasing;
  readonly exit: BezierEasing;
  /** Shortest the entrance may be squeezed to in a short window. */
  readonly minMs: number;
}

export interface MotionTable {
  readonly 'caption-word': CaptionWordTiming;
  readonly 'emoji-pop': EmojiPopTiming;
  readonly 'overlay-graphic': OverlayTiming;
  /** The built-in fade of a style without broll.json; a style's own transitions are its data. */
  readonly 'broll-entrance': BrollEntranceTiming;
  readonly 'cue-card': ElementTiming;
  readonly 'hook-card': ElementTiming;
}

export type MotionElement = keyof MotionTable;

const POP = { popPeakAt: 0.35, popGrow: EASINGS.enter, popSettle: EASINGS.settle } as const;
const ENGINE = { drawnBy: 'engine', staggerMs: 0 } as const;
const LOTTIE = { drawnBy: 'lottie', staggerMs: 0 } as const;

/** One table, read through motionTiming(). B-roll exits mirror their entrance (broll-motion). */
export const MOTION_TIMING: Readonly<Record<MotionIntensity, MotionTable>> = {
  subtle: {
    'caption-word': {
      ...ENGINE,
      ...POP,
      inMs: 260,
      outMs: 0,
      enter: EASINGS.enterSoft,
      exit: EASINGS.exit,
    },
    'emoji-pop': {
      ...ENGINE,
      ...{ inMs: 280, outMs: 240, lifeMs: 1400, enter: EASINGS.enter, exit: EASINGS.exit },
      ...{ grow: EASINGS.enter, startScale: 0.5, exitShrink: 0.1 },
    },
    'overlay-graphic': {
      ...ENGINE,
      ...{ inMs: 500, outMs: 360, enter: EASINGS.enterSoft, exit: EASINGS.exit, staggerMs: 100 },
      ...{ leadMs: 250, holdMs: 900, itemInMs: 420 },
    },
    'broll-entrance': {
      ...ENGINE,
      ...{ inMs: 260, outMs: 260, minMs: 130, enter: EASINGS.standard, exit: EASINGS.standard },
    },
    'cue-card': { ...LOTTIE, inMs: 500, outMs: 300, enter: EASINGS.enter, exit: EASINGS.exit },
    'hook-card': { ...LOTTIE, inMs: 600, outMs: 350, enter: EASINGS.enter, exit: EASINGS.exit },
  },
  normal: {
    'caption-word': {
      ...ENGINE,
      ...POP,
      inMs: 220,
      outMs: 0,
      enter: EASINGS.enter,
      exit: EASINGS.exit,
    },
    'emoji-pop': {
      ...ENGINE,
      ...{ inMs: 220, outMs: 200, lifeMs: 1400, enter: EASINGS.enter, exit: EASINGS.exit },
      ...{ grow: { kind: 'back-out', overshoot: 2.2 }, startScale: 0.3, exitShrink: 0.15 },
    },
    'overlay-graphic': {
      ...ENGINE,
      ...{ inMs: 400, outMs: 300, enter: EASINGS.enter, exit: EASINGS.exit, staggerMs: 90 },
      ...{ leadMs: 200, holdMs: 800, itemInMs: 350 },
    },
    'broll-entrance': {
      ...ENGINE,
      ...{ inMs: 200, outMs: 200, minMs: 100, enter: EASINGS.standard, exit: EASINGS.standard },
    },
    'cue-card': {
      ...LOTTIE,
      ...{ inMs: 400, outMs: 250, enter: EASINGS.enterSharp, exit: EASINGS.exitSharp },
    },
    'hook-card': {
      ...LOTTIE,
      ...{ inMs: 500, outMs: 300, enter: EASINGS.enterSharp, exit: EASINGS.exitSharp },
    },
  },
  punchy: {
    'caption-word': {
      ...{ ...ENGINE, ...POP, inMs: 180, outMs: 0 },
      ...{ enter: EASINGS.enterSharp, exit: EASINGS.exitSharp },
    },
    'emoji-pop': {
      ...ENGINE,
      ...{ inMs: 180, outMs: 160, lifeMs: 1200, enter: EASINGS.enter, exit: EASINGS.exitSharp },
      ...{ grow: { kind: 'back-out', overshoot: 2.8 }, startScale: 0.2, exitShrink: 0.2 },
    },
    'overlay-graphic': {
      ...ENGINE,
      ...{ inMs: 320, outMs: 220, enter: EASINGS.enterSharp, exit: EASINGS.exitSharp },
      ...{ staggerMs: 60, leadMs: 160, holdMs: 700, itemInMs: 280 },
    },
    'broll-entrance': {
      ...ENGINE,
      ...{ inMs: 160, outMs: 160, minMs: 80, enter: EASINGS.enterSharp, exit: EASINGS.enterSharp },
    },
    'cue-card': {
      ...LOTTIE,
      ...{ inMs: 320, outMs: 200, enter: EASINGS.enterSharp, exit: EASINGS.exitSharp },
    },
    'hook-card': {
      ...LOTTIE,
      ...{ inMs: 400, outMs: 250, enter: EASINGS.enterSharp, exit: EASINGS.exitSharp },
    },
  },
};

/** The row for one element kind at one intensity (normal when absent). */
export function motionTiming<K extends MotionElement>(
  element: K,
  intensity: MotionIntensity = DEFAULT_MOTION_INTENSITY,
): MotionTable[K] {
  return MOTION_TIMING[intensity][element];
}

/**
 * When sibling `index` of `count` starts, ms after the first: `staggerMs` apart, squeezed so
 * the last starts within STAGGER_CAP_MS.
 */
export function staggerOffset(timing: ElementTiming, index: number, count: number): number {
  if (count <= 1 || index <= 0) return 0;
  const step = Math.min(timing.staggerMs, STAGGER_CAP_MS / (count - 1));
  return index * step;
}
