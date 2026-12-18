import {
  resolveAnchor,
  type EditPlan,
  type PlanIssue,
  type TimeRange,
  type Timeline,
  type Visual,
} from '@reelsmith/schema';
import type { Rect } from '../domain/geometry.js';
import { HELD_FOR_HOOK, windowAfterHook } from '../domain/hook-wins.js';
import { defaultTheme, findTheme, themeIds } from '../domain/visual-themes.js';
import type { MotionFamily, Theme, VisualFrameFn } from '../ports/visual-frames.port.js';

/**
 * Places plan.visuals on the output timeline for the visual pass: each one's anchored window,
 * its kept words, its theme, and when it must be gone (the next visual's start). viz draws
 * the frames; this only decides what to ask it.
 */
export interface ScheduledVisual {
  readonly visual: Visual;
  readonly theme: Theme;
  readonly window: TimeRange;
  readonly words: Timeline['words'];
  readonly exitByMs?: number;
  /** Where the speaker is while it shows (lower-plate and behind-speaker, with a face track). */
  readonly speakerBoxes?: readonly Rect[];
  /** The speaker's head while it shows; viz never covers it. */
  readonly faceBox?: Rect;
  /** Where a split's speaker half aims if this visual falls back to a split (split-band.ts). */
  readonly splitAim?: { readonly x: number; readonly y: number };
  /** The reel's motion family, from the style slot `motion.family`. */
  readonly family?: MotionFamily;
  /** Output ms of the music's beats (RenderRequest.beatsMs); absent: nothing snaps. */
  readonly beatsMs?: readonly number[];
}

export interface VisualSetup {
  readonly visuals: readonly ScheduledVisual[];
  readonly issues: readonly PlanIssue[];
}

function warning(issue: Omit<PlanIssue, 'severity'>): PlanIssue {
  return { severity: 'warning', ...issue };
}

function themeFor(visual: Visual, at: string): { theme: Theme; issues: PlanIssue[] } {
  const found = findTheme(visual.theme);
  if (found !== undefined) return { theme: found, issues: [] };
  const hint = `Known themes: ${themeIds().join(', ')}.`;
  const message = `Visual "${visual.id}" asks for theme "${visual.theme}", which does not exist; it uses the default.`;
  return {
    theme: defaultTheme(),
    issues: [warning({ code: 'VISUAL_THEME_UNKNOWN', path: `${at}.theme`, message, hint })],
  };
}

function placed(visual: Visual, at: string, timeline: Timeline) {
  const window = resolveAnchor(timeline, visual.anchor);
  if (window === undefined) {
    const message = `Every word visual "${visual.id}" is anchored to was cut, so it is not shown.`;
    return { issues: [warning({ code: 'VISUAL_WORDS_CUT', path: `${at}.anchor`, message })] };
  }
  const { theme, issues } = themeFor(visual, at);
  const words = timeline.words.filter(
    (word) => word.i >= visual.anchor.startWord && word.i <= visual.anchor.endWord,
  );
  return { visual: { visual, theme, window, words }, issues };
}

function withExits(visuals: readonly ScheduledVisual[]): ScheduledVisual[] {
  const sorted = [...visuals].sort((a, b) => a.window.startMs - b.window.startMs);
  return sorted.map((item, i) => {
    const next = sorted[i + 1];
    return next === undefined ? item : { ...item, exitByMs: next.window.startMs };
  });
}

/** The visual without its exit, which withExits works out again. */
function withoutExit(item: ScheduledVisual): ScheduledVisual {
  const { visual, theme, window, words, speakerBoxes, faceBox, splitAim, family, beatsMs } = item;
  return {
    visual,
    theme,
    window,
    words,
    ...(speakerBoxes === undefined ? {} : { speakerBoxes }),
    ...(faceBox === undefined ? {} : { faceBox }),
    ...(splitAim === undefined ? {} : { splitAim }),
    ...(family === undefined ? {} : { family }),
    ...(beatsMs === undefined ? {} : { beatsMs }),
  };
}

/**
 * The hook card wins the opening (decision 0013): a split or face-circle visual that would show
 * while the hook is on (until `hookEndMs`) starts when it ends, and one whose words end first is
 * left out; the footage cut and the viz board both follow the window, so they still cut together.
 * Exits are worked out again. The warnings come from the plan check (hook-overlaps.ts).
 * Unchanged without a hook or a split in the hook time.
 */
export function holdSplitsForHook(setup: VisualSetup, hookEndMs: number | undefined): VisualSetup {
  if (hookEndMs === undefined) return setup;
  const inHook = (item: ScheduledVisual) =>
    HELD_FOR_HOOK.includes(item.visual.layout) && item.window.startMs < hookEndMs;
  if (!setup.visuals.some(inHook)) return setup;
  const moved = setup.visuals.flatMap((item) => {
    if (!inHook(item)) return [withoutExit(item)];
    const window = windowAfterHook(item.window, hookEndMs);
    return window === undefined ? [] : [{ ...withoutExit(item), window }];
  });
  return { ...setup, visuals: withExits(moved) };
}

/** Every motion family; a test keeps the mural style's `motion.family` enum equal to it. */
export const MOTION_FAMILIES = ['pop', 'slide', 'type'] as const satisfies readonly MotionFamily[];

/** The style slot `motion.family`, when it names a known family (the slot check rejects others). */
function motionFamily(slots: Readonly<Record<string, unknown>>): MotionFamily | undefined {
  const motion = slots['motion'];
  if (typeof motion !== 'object' || motion === null) return undefined;
  const family = (motion as Record<string, unknown>)['family'];
  return MOTION_FAMILIES.find((known) => known === family);
}

export function setUpVisuals(
  plan: EditPlan,
  timeline: Timeline,
  frames: VisualFrameFn | undefined,
): VisualSetup {
  const planned = plan.visuals ?? [];
  if (planned.length === 0) return { visuals: [], issues: [] };
  if (frames === undefined) {
    const message = `${String(planned.length)} data visuals were skipped: no visual engine is installed.`;
    return {
      visuals: [],
      issues: [warning({ code: 'VISUALS_UNAVAILABLE', path: 'visuals', message })],
    };
  }
  const family = motionFamily(plan.style.slots);
  const withFamily = family === undefined ? {} : { family };
  const results = planned.map((visual, i) => placed(visual, `visuals[${String(i)}]`, timeline));
  const visuals = results.flatMap((result) =>
    result.visual === undefined ? [] : [{ ...result.visual, ...withFamily }],
  );
  return { visuals: withExits(visuals), issues: results.flatMap((result) => result.issues) };
}

/** How far viz moves a moment onto a beat (viz's beat snap); beats further off never matter. */
const BEAT_REACH_MS = 120;

/** The beats a visual can land on: within reach of its words (entrance and actions alike). */
function beatsNear(window: TimeRange, beatsMs: readonly number[]): readonly number[] {
  const from = window.startMs - BEAT_REACH_MS;
  const to = window.endMs + BEAT_REACH_MS;
  return beatsMs.filter((beat) => beat >= from && beat <= to);
}

/**
 * Every visual with the music's beats near its words (RenderRequest.beatsMs, output ms), so
 * viz lands its entrance and actions on them (#32); picked once per visual, so viz's per-frame
 * work stays small. Unchanged without beats; a visual with none in reach gets none.
 */
export function withBeats(setup: VisualSetup, beatsMs: readonly number[] | undefined): VisualSetup {
  if (beatsMs === undefined || beatsMs.length === 0) return setup;
  const visuals = setup.visuals.map((item) => {
    const near = beatsNear(item.window, beatsMs);
    return near.length === 0 ? item : { ...item, beatsMs: near };
  });
  return { ...setup, visuals };
}
