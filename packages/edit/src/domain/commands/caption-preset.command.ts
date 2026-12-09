import type { CaptionTweaks, EditPlan, PlanIssue, Result } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import { prepareEdit } from '../slice-command.js';

type EditResult = Result<EditCommand, PlanIssue[]>;

/** Picks the style's caption preset (an id from `list_assets`); it keeps any tweaks. */
export function setCaptionPreset(plan: EditPlan, options: { readonly preset: string }): EditResult {
  return prepareEdit(plan, {
    key: 'captions',
    value: { ...plan.captions, preset: options.preset },
    description: `Caption preset → ${options.preset}`,
  });
}

/**
 * Earlier tweaks with `next` over them; `pop` merges field by field, so setting only its scale
 * keeps an earlier ms or spacing. (`lines` is replaced whole: its object form needs both fields.)
 */
function mergedTweaks(earlier: CaptionTweaks | undefined, next: CaptionTweaks): CaptionTweaks {
  const merged = { ...earlier, ...next };
  if (earlier?.pop === undefined || next.pop === undefined) return merged;
  return { ...merged, pop: { ...earlier.pop, ...next.pop } };
}

/** Adds small caption changes on top of the preset; fields given here win over earlier tweaks. */
export function setCaptionTweaks(
  plan: EditPlan,
  options: { readonly tweaks: CaptionTweaks },
): EditResult {
  return prepareEdit(plan, {
    key: 'captions',
    value: { ...plan.captions, tweaks: mergedTweaks(plan.captions.tweaks, options.tweaks) },
    description: `Caption tweaks → ${Object.keys(options.tweaks).join(', ')}`,
  });
}

/** Removes every caption tweak (the key itself, not an empty object). */
export function clearCaptionTweaks(plan: EditPlan): EditResult {
  const captions = Object.fromEntries(
    Object.entries(plan.captions).filter(([key]) => key !== 'tweaks'),
  ) as EditPlan['captions'];
  return prepareEdit(plan, {
    key: 'captions',
    value: captions,
    description: 'Cleared caption tweaks',
  });
}
