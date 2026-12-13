// Which draft window a stalled player is waiting for. Playback stalls at the END of what is
// buffered, which is still inside the playhead's window (QA saw 5.40 s and 5.99 s with window 1
// missing): judging only the playhead's window there looked fine and froze in silence (QA H2).

import type { Current, CurrentAsk } from './draft-context.js';
import { windowRange } from './draft-grid.js';
import { windowKey } from './draft-pipeline.js';

/** How close to its window's end a stall counts as waiting for the next window. */
export const EDGE_MS = 1000;

export interface StallFacts {
  /** The playhead on the reel's (output) clock. */
  readonly playheadMs: number;
  readonly playheadWindow: number;
  readonly durationMs: number;
  /** One reel frame: a stall on the last frame is the end of the reel, not of the draft. */
  readonly frameMs: number;
  /** The window's end on the reel's clock, or undefined past the reel's end. */
  windowEndMs(window: number): number | undefined;
  /** True when the player holds this window's current draft. */
  has(window: number): boolean;
}

/**
 * The window the stall waits for: the playhead's window when it is missing, else the next one
 * when the playhead is near its window's end and the next is missing; undefined when nothing
 * drafted is missing (the reel ended, or the stall has another cause such as audio).
 */
export function stalledOn(f: StallFacts): number | undefined {
  if (f.playheadMs >= f.durationMs - f.frameMs) return undefined;
  if (!f.has(f.playheadWindow)) return f.playheadWindow;
  const end = f.windowEndMs(f.playheadWindow);
  const next = f.playheadWindow + 1;
  if (end === undefined || end - f.playheadMs > EDGE_MS) return undefined;
  if (f.windowEndMs(next) === undefined || f.has(next)) return undefined;
  return next;
}

/** The facts of a stall now: the playhead on the reel's clock and what the player holds. */
export function stallFacts(req: {
  readonly current: Current;
  readonly now: CurrentAsk;
  readonly view: { has(window: number, key: string): boolean };
}): StallFacts {
  const { current, now, view } = req;
  const { ask } = current;
  return {
    playheadMs: now.outputMs(current),
    playheadWindow: now.playheadWindow(current),
    durationMs: ask.durationMs,
    frameMs: current.frameMs,
    windowEndMs: (w) => windowRange(w, ask.durationMs, ask.frameMs)?.endMs,
    has: (w) => view.has(w, windowKey(ask, w)),
  };
}
