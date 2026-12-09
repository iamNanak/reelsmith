import type { TimeRange } from '@reelsmith/schema';
import type { CueMarkers, PhaseSpan } from './lottie-markers.js';

/**
 * Lines a designer animation up with the spoken words, in output ms:
 *
 *   startMs ── in ──▶ anchorStartMs ── hold ──▶ anchorEndMs ── out ──▶ endMs
 *
 * The entrance finishes exactly as the first word starts; the hold lasts while the words are
 * spoken (frozen or looping); the exit plays at natural speed. Times are ms, so the result does
 * not depend on the video's frame rate.
 *
 * An **opening** cue (a hook card, decision 0013) is on screen from its anchor's start already
 * settled: its entrance is skipped, so the first frame shows the end of `in` (a good thumbnail):
 *
 *   startMs = anchorStartMs ── hold ──▶ anchorEndMs ── out ──▶ endMs
 */
export interface Cue {
  readonly markers: CueMarkers;
  readonly startMs: number;
  readonly anchorStartMs: number;
  readonly anchorEndMs: number;
  readonly endMs: number;
}

function spanMs(span: PhaseSpan, fps: number): number {
  return (span.durationFrames * 1000) / fps;
}

export interface PlanCueOptions {
  /** Skip the entrance: the cue starts settled at `anchor.startMs`. */
  readonly opening?: boolean;
}

export function planCue(markers: CueMarkers, anchor: TimeRange, options: PlanCueOptions = {}): Cue {
  const inMs = options.opening === true ? 0 : spanMs(markers.in, markers.fps);
  const outMs = spanMs(markers.out, markers.fps);
  return {
    markers,
    startMs: Math.max(0, anchor.startMs - inMs),
    anchorStartMs: anchor.startMs,
    anchorEndMs: anchor.endMs,
    endMs: anchor.endMs + outMs,
  };
}

function framesSince(fromMs: number, atMs: number, fps: number): number {
  return ((atMs - fromMs) * fps) / 1000;
}

function holdFrame(cue: Cue, atMs: number): number {
  const { hold, fps } = cue.markers;
  if (hold.durationFrames <= 0) return hold.startFrame;
  return hold.startFrame + (framesSince(cue.anchorStartMs, atMs, fps) % hold.durationFrames);
}

/** The (fractional) Lottie frame to draw at output time `atMs`; undefined when not on screen. */
export function cueFrameAt(cue: Cue, atMs: number): number | undefined {
  const { markers } = cue;
  if (atMs < cue.startMs || atMs >= cue.endMs) return undefined;
  if (atMs < cue.anchorStartMs) {
    const entranceStartMs = cue.anchorStartMs - spanMs(markers.in, markers.fps);
    return markers.in.startFrame + framesSince(entranceStartMs, atMs, markers.fps);
  }
  if (atMs < cue.anchorEndMs) return holdFrame(cue, atMs);
  return markers.out.startFrame + framesSince(cue.anchorEndMs, atMs, markers.fps);
}
