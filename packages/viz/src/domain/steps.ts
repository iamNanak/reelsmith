import { snapToBeats } from './beat-snap.js';
import { easedProgress, type Motion, type SpokenWord } from './motion.js';
import type { VisualAction } from './steps-slot.js';

/**
 * Local ms (from the visual's start) of the first shown word with `i >= step.atWord`, moved
 * onto the nearest music beat within 120 ms when `beatsMs` (local ms) has one.
 * Undefined when no such word is shown (the step never fires) or words are unknown.
 */
export function stepStartMs(
  step: VisualAction,
  spoken: readonly SpokenWord[] | undefined,
  beatsMs?: readonly number[],
): number | undefined {
  const wordMs = spoken?.find((word) => word.i >= step.atWord)?.startMs;
  return wordMs === undefined ? undefined : snapToBeats(wordMs, beatsMs);
}

/** Steps whose word has been reached, in listed order, with eased progress over one item entrance. */
export function activeSteps(
  steps: readonly VisualAction[],
  motion: Motion,
): readonly { step: VisualAction; progress: number }[] {
  const { itemInMs } = motion.timing;
  const active: { step: VisualAction; progress: number }[] = [];
  for (const step of steps) {
    const startMs = stepStartMs(step, motion.spoken, motion.beatsMs);
    if (startMs === undefined || motion.localMs < startMs) continue;
    active.push({ step, progress: easedProgress(motion.localMs, startMs, startMs + itemInMs) });
  }
  return active;
}
