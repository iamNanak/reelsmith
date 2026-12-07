import type { EditPlan, PlanIssue, Result } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import { prepareEdit } from '../slice-command.js';

type EditResult = Result<EditCommand, PlanIssue[]>;

/** Turns word-by-word captions on or off. */
export function setCaptionsEnabled(
  plan: EditPlan,
  options: { readonly enabled: boolean },
): EditResult {
  return prepareEdit(plan, {
    key: 'captions',
    value: { ...plan.captions, enabled: options.enabled },
    description: options.enabled ? 'Turned captions on' : 'Turned captions off',
  });
}

/** Adds or removes emphasis on one transcript word (by its index). */
export function setCaptionEmphasis(
  plan: EditPlan,
  options: { readonly word: number; readonly emphasized: boolean },
): EditResult {
  const { word, emphasized } = options;
  const { emphasis } = plan.captions;
  const has = emphasis.includes(word);
  let next = emphasis.filter((index) => index !== word);
  if (emphasized) {
    next = has ? emphasis : [...emphasis, word];
  }
  return prepareEdit(plan, {
    key: 'captions',
    value: { ...plan.captions, emphasis: next },
    description: emphasized
      ? `Emphasized word ${String(word)}`
      : `Removed emphasis from word ${String(word)}`,
  });
}

/** Replaces the caption text of one transcript word; its timing is unchanged. */
export function setCaptionOverride(
  plan: EditPlan,
  options: { readonly word: number; readonly text: string },
): EditResult {
  const { word, text } = options;
  const { overrides } = plan.captions;
  const exists = overrides.some((override) => override.word === word);
  const next = exists
    ? overrides.map((override) => (override.word === word ? { word, text } : override))
    : [...overrides, { word, text }];
  return prepareEdit(plan, {
    key: 'captions',
    value: { ...plan.captions, overrides: next },
    description: `Set caption of word ${String(word)} to "${text}"`,
  });
}

/** Shows the transcript's own text for a word again. */
export function clearCaptionOverride(
  plan: EditPlan,
  options: { readonly word: number },
): EditResult {
  const overrides = plan.captions.overrides.filter((override) => override.word !== options.word);
  return prepareEdit(plan, {
    key: 'captions',
    value: { ...plan.captions, overrides },
    description: `Cleared caption override on word ${String(options.word)}`,
  });
}
