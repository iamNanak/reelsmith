// QA NEW-4: about 8 s from an edit to its new draft. A timing log of each step, from the revise
// answer to the window in the player, so the wait can be measured in Chrome before any bigger
// change (video-first drafts). Read it in the console with the Verbose level on.

type Sink = (...args: unknown[]) => void;

/**
 * The wait after a revise answer: not the 800 ms quiet time, just enough to fold the store sets
 * of one answer (and a burst of answers) into one request, so the engine does not start a draft
 * that the next set aborts at once.
 */
export const REVISE_DELAY_MS = 50;

/** How long to wait after an edit: a new saved plan (a revise answer) drafts almost at once. */
export function editDelayMs(req: {
  before: string | undefined;
  after: string | undefined;
  debounceMs: number;
}): number {
  return req.after !== undefined && req.after !== req.before ? REVISE_DELAY_MS : req.debounceMs;
}

export function createDraftTiming(deps: { now: () => number; sink: Sink }) {
  let planAt = deps.now();
  const step = (name: string, detail: Record<string, unknown> = {}): void => {
    deps.sink('[draft-timing]', name, { ...detail, sincePlanMs: Math.round(deps.now() - planAt) });
  };
  return {
    /** A revise answer: later steps count from here. */
    plan: (planId: string): void => {
      planAt = deps.now();
      step('plan answer', { planId });
    },
    step,
  };
}

const debug: Sink = (...args) => {
  console.debug(...args);
};

export const draftTiming = createDraftTiming({ now: () => performance.now(), sink: debug });

/**
 * The delay after each edit, remembering the last planId: a new one is a revise answer, and the
 * timing log counts from it.
 */
export function editDelays(debounceMs: number): (planId: string | undefined) => number {
  let last: string | undefined;
  return (planId) => {
    const delay = editDelayMs({ before: last, after: planId, debounceMs });
    last = planId;
    if (planId !== undefined && delay !== debounceMs) draftTiming.plan(planId);
    return delay;
  };
}
