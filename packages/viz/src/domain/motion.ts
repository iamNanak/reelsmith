import { splitActiveRange, type TimeRange, type TimelineWord } from '@reelsmith/schema';
import { snapToBeats } from './beat-snap.js';
import { ease } from './easing.js';
import { motionTiming, type MotionIntensity, type OverlayTiming } from './motion-timing.js';

const NORMAL = motionTiming('overlay-graphic');
/** Entry length at normal intensity (the shared motion table's overlay-graphic row). */
export const ENTRY_MS = NORMAL.inMs;
/** Fade-out length at normal intensity; the fade ends before the next visual starts. */
export const EXIT_MS = NORMAL.outMs;
/** The visual starts entering this long before its first word, so it is in place on time. */
export const LEAD_MS = NORMAL.leadMs;
/** How long the visual stays after its last word when nothing follows it. */
export const HOLD_MS = NORMAL.holdMs;

/** When a visual is on screen, in output ms. */
export interface MotionTiming {
  /** Output ms of the anchored words (resolveAnchor). */
  readonly window: TimeRange;
  /** The anchored words that survive the cuts, with their output timing. */
  readonly words?: readonly TimelineWord[];
  /** Output ms the visual must be gone by: the next visual's start. */
  readonly exitByMs?: number;
  /** True for a split visual: hard cuts on its words, no lead, hold, fade or rise. */
  readonly hardCut?: boolean;
  /** The shared motion table's intensity; normal when absent. */
  readonly intensity?: MotionIntensity;
  /**
   * Output ms of the music's beats, sorted (mcp sends them only for a clear beat). The entrance
   * and each action move onto the nearest one within 120 ms; absent or empty, nothing moves.
   */
  readonly beatsMs?: readonly number[];
}

function rowOf(timing: MotionTiming): OverlayTiming {
  return motionTiming('overlay-graphic', timing.intensity);
}

/** Output ms during which the visual draws anything. */
export function visualActiveRange(timing: MotionTiming): TimeRange {
  // A split's hard cut stays on its word (no beat snap): render cuts the footage there too.
  if (timing.hardCut === true) return splitActiveRange(timing.window, timing.exitByMs);
  const row = rowOf(timing);
  const startMs = Math.max(0, snapToBeats(timing.window.startMs, timing.beatsMs) - row.leadMs);
  const holdEnd = timing.window.endMs + row.holdMs;
  const endMs = Math.min(holdEnd, timing.exitByMs ?? holdEnd);
  return { startMs, endMs: Math.max(startMs, endMs) };
}

/** A word as it is heard: its text and when it starts and ends, in ms from the visual's start. */
export interface SpokenWord {
  /** The transcript word index (TimelineWord.i). */
  readonly i: number;
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
}

/** Where one frame sits in a visual's life. Times are ms from the visual's start. */
export interface Motion {
  readonly localMs: number;
  readonly durationMs: number;
  /** When values land: the end of the stressed word. */
  readonly settleMs: number;
  /** When the fade-out starts. */
  readonly exitStartMs: number;
  /** Entry progress 0..1, eased out. */
  readonly entry: number;
  /** Whole-visual opacity: fades in on entry and out on exit. */
  readonly opacity: number;
  /** Data progress 0..1 (counter, bar length, line draw), eased out, 1 from settleMs on. */
  readonly value: number;
  /** The shared motion table's overlay row this visual moves by (stagger, item entrances). */
  readonly timing: OverlayTiming;
  /** The anchored words in the order spoken; missing when the timing has none. */
  readonly spoken?: readonly SpokenWord[];
  /** The music's beats in local ms (MotionTiming.beatsMs); missing without beats. */
  readonly beatsMs?: readonly number[];
}

/** The words heard on screen, in local ms; a word joined to another shows under that one. */
function spokenWords(timing: MotionTiming, startMs: number): { spoken?: readonly SpokenWord[] } {
  if (timing.words === undefined) return {};
  const spoken = timing.words
    .filter((word) => word.joinedTo === undefined)
    .map((word) => ({
      i: word.i,
      text: word.text,
      startMs: word.output.startMs - startMs,
      endMs: word.output.endMs - startMs,
    }));
  return { spoken };
}

/** The beats in local ms, so actions can land on them; nothing without beats. */
function localBeats(timing: MotionTiming, startMs: number): { beatsMs?: readonly number[] } {
  const beats = timing.beatsMs;
  if (beats === undefined || beats.length === 0) return {};
  return { beatsMs: beats.map((beat) => beat - startMs) };
}

/** The word values settle on: the emphasised one, else the first with a digit, else the last. */
export function stressedWord(words: readonly TimelineWord[]): TimelineWord | undefined {
  return (
    words.find((word) => word.emphasis) ??
    words.find((word) => /\d/u.test(word.text)) ??
    words.at(-1)
  );
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Eased-out progress of `localMs` from `fromMs` to `toMs`: 0 before, 1 after. */
export function easedProgress(localMs: number, fromMs: number, toMs: number): number {
  if (toMs <= fromMs) return localMs >= toMs ? 1 : 0;
  return ease(NORMAL.enter, clamp01((localMs - fromMs) / (toMs - fromMs)));
}

function settleTime(timing: MotionTiming, startMs: number, exitStartMs: number): number {
  const word = stressedWord(timing.words ?? []);
  const absolute = word?.output.endMs ?? timing.window.endMs;
  return Math.max(rowOf(timing).inMs, Math.min(absolute - startMs, exitStartMs));
}

/** Motion for the frame at output time `atMs`, or undefined when the visual is off screen. */
export function motionAt(timing: MotionTiming, atMs: number): Motion | undefined {
  const range = visualActiveRange(timing);
  if (atMs < range.startMs || atMs >= range.endMs) return undefined;
  const localMs = atMs - range.startMs;
  const durationMs = range.endMs - range.startMs;
  const row = rowOf(timing);
  const exitStartMs = Math.max(0, durationMs - row.outMs);
  if (timing.hardCut === true) return hardCutMotion(timing, range, localMs);
  const settleMs = settleTime(timing, range.startMs, exitStartMs);
  const entry = ease(row.enter, clamp01(localMs / row.inMs));
  const exit = 1 - ease(row.exit, clamp01((localMs - exitStartMs) / row.outMs));
  return {
    localMs,
    durationMs,
    settleMs,
    exitStartMs,
    entry,
    opacity: Math.min(entry, exit),
    value: easedProgress(localMs, 0, settleMs),
    timing: row,
    ...spokenWords(timing, range.startMs),
    ...localBeats(timing, range.startMs),
  };
}

/** Fully in place from the first frame to the last; only the data (a counter) still moves. */
function hardCutMotion(timing: MotionTiming, range: TimeRange, localMs: number): Motion {
  const durationMs = range.endMs - range.startMs;
  const settleMs = Math.min(durationMs, settleTime(timing, range.startMs, durationMs));
  return {
    localMs,
    durationMs,
    settleMs,
    exitStartMs: durationMs,
    entry: 1,
    opacity: 1,
    value: easedProgress(localMs, 0, settleMs),
    timing: rowOf(timing),
    ...spokenWords(timing, range.startMs),
    ...localBeats(timing, range.startMs),
  };
}
