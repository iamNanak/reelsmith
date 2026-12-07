import { err, replaceRuleKey, type EditPlan, type PlanIssue, type Result } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import { itemNotFound } from '../edit-issues.js';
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

/**
 * Adds a caption dictionary rule (`captions.replace`), or changes the rule for the same words
 * (case and edge punctuation ignored): wherever those words are spoken, show `to` instead.
 */
export function setCaptionReplace(
  plan: EditPlan,
  options: { readonly from: string; readonly to: string },
): EditResult {
  const { from, to } = options;
  const key = replaceRuleKey(from);
  const { replace } = plan.captions;
  const exists = replace.some((rule) => replaceRuleKey(rule.from) === key);
  const next = exists
    ? replace.map((rule) => (replaceRuleKey(rule.from) === key ? { from, to } : rule))
    : [...replace, { from, to }];
  return prepareEdit(plan, {
    key: 'captions',
    value: { ...plan.captions, replace: next },
    description: `Set caption dictionary "${from}" → "${to}"`,
  });
}

/** Removes the caption dictionary rule for these words; the transcript text shows again. */
export function clearCaptionReplace(
  plan: EditPlan,
  options: { readonly from: string },
): EditResult {
  const key = replaceRuleKey(options.from);
  const { replace } = plan.captions;
  const rule = replace.find((candidate) => replaceRuleKey(candidate.from) === key);
  if (rule === undefined) {
    const known = replace.map((candidate) => candidate.from);
    const missing = { path: 'captions.replace', noun: 'caption dictionary rule', id: options.from };
    return err([itemNotFound({ ...missing, known })]);
  }
  return prepareEdit(plan, {
    key: 'captions',
    value: { ...plan.captions, replace: replace.filter((candidate) => candidate !== rule) },
    description: `Removed caption dictionary rule "${rule.from}"`,
  });
}
