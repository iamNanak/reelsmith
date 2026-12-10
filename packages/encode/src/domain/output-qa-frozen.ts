import type { FrameDiff, Stretch } from './output-qa-log.js';

/** A held picture this long or longer is frozen. */
const FROZEN_MIN_HOLD_MS = 1000;
/**
 * scdet's frame difference (% of full scale, on the 270×480 gray copy) below which a frame did
 * not move. A held frame measures about 0.01 after encoding; a still talking head stays above 0.1.
 */
const STILL_DIFF = 0.025;
/** Moving frames inside a hold up to this long (a caption changing word) do not end it. */
const BRIDGE_MS = 400;
/** ...as long as this share of the hold's frames are still. */
const STILL_SHARE = 0.6;

interface Run {
  startMs: number;
  /** Time of the last still frame. */
  lastMs: number;
  still: number;
  frames: number;
}

/** Runs of still frames, bridging short moving gaps. */
function stillRuns(diffs: readonly FrameDiff[]): Run[] {
  const runs: Run[] = [];
  let run: Run | undefined;
  for (const { ms, diff } of diffs) {
    const still = diff < STILL_DIFF;
    if (run !== undefined && ms - run.lastMs > BRIDGE_MS) run = undefined;
    if (!still) {
      if (run !== undefined) run.frames += 1;
      continue;
    }
    if (run === undefined) {
      run = { startMs: ms, lastMs: ms, still: 0, frames: 0 };
      runs.push(run);
    }
    run.lastMs = ms;
    run.still += 1;
    run.frames += 1;
  }
  return runs;
}

/**
 * Stretches where the picture holds still for FROZEN_MIN_HOLD_MS or more. Short moving gaps are
 * bridged, so captions changing word by word over a frozen speaker still count as frozen.
 */
export function frozenStretches(diffs: readonly FrameDiff[]): Stretch[] {
  const frameMs = (diffs[1]?.ms ?? 0) - (diffs[0]?.ms ?? 0);
  return stillRuns(diffs)
    .map((run) => ({ run, stretch: { startMs: run.startMs, endMs: run.lastMs + frameMs } }))
    .filter(({ run, stretch }) => {
      const long = stretch.endMs - stretch.startMs >= FROZEN_MIN_HOLD_MS;
      return long && run.still >= run.frames * STILL_SHARE;
    })
    .map(({ stretch }) => stretch);
}
