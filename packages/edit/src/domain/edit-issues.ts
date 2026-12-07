import type { PlanIssue } from '@reelsmith/schema';

function error(code: string, path: string, text: { message: string; hint: string }): PlanIssue {
  return { severity: 'error', code, path, ...text };
}

export interface MissingItem {
  /** Where the items live in the plan, e.g. `cuts` or `audio.sfx`. */
  readonly path: string;
  /** What one item is called in plain words, e.g. `cut` or `sound effect`. */
  readonly noun: string;
  readonly id: string;
  /** The ids that do exist, offered in the hint. */
  readonly known: readonly string[];
}

/** An edit addressed an id the plan does not have. */
export function itemNotFound(missing: MissingItem): PlanIssue {
  const hint =
    missing.known.length === 0
      ? `The plan has no ${missing.noun} yet.`
      : `Use one of: ${missing.known.join(', ')}.`;
  return error('ITEM_NOT_FOUND', missing.path, {
    message: `No ${missing.noun} with id "${missing.id}"`,
    hint,
  });
}

/** An edit that would leave the plan exactly as it is. */
export function noChange(description: string): PlanIssue {
  return error('NO_CHANGE', '', {
    message: `Nothing to change: the plan already matches "${description}"`,
    hint: 'Check the current plan; this edit is already in place.',
  });
}

/** A command was applied or undone on a plan that is not the one it was made for. */
export function planChanged(path: string): PlanIssue {
  return error('PLAN_CHANGED', path, {
    message: `"${path}" is not what this edit expects; the plan changed since the edit was made`,
    hint: 'Undo the later edits first, or make this edit again on the current plan.',
  });
}

/** A composite edit with no steps. */
export function emptyEdit(): PlanIssue {
  return error('EMPTY_EDIT', '', {
    message: 'This edit has no steps',
    hint: 'Give at least one command.',
  });
}
