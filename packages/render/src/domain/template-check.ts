import { engineError, type EngineError } from '@reelsmith/schema';
import { findTemplateSlots } from './lottie-layers.js';
import { readCueMarkers } from './lottie-markers.js';
import type { BinderConfig } from './binder.js';

/**
 * Checks that a template can play every binder its slot schema declares: the template is a
 * usable Lottie, each binder's text layer exists, and its cue group has in/hold/out markers.
 * A binder whose cues play their own Lottie (`ownTemplate`, the hook card's preset files) is
 * not checked here: each of those files is checked when the style is read
 * (hook-template-check.ts), and each cue is scheduled from its own file's markers.
 */
export function checkTemplateForBinders(
  template: unknown,
  configs: readonly BinderConfig[],
): EngineError[] {
  const slots = findTemplateSlots(template);
  if (!slots.ok) return [slots.error];
  return configs.flatMap((config) => {
    if (config.ownTemplate === true) return [];
    const problems: EngineError[] = [];
    if (!slots.value.texts.includes(config.textLayer)) {
      problems.push(
        engineError(
          'TEMPLATE_SLOT_MISSING',
          `template.json has no text layer "slot:${config.textLayer}" for slot "${config.slot}".`,
          `Name the text layer slot:${config.textLayer} in the Lottie export.`,
        ),
      );
    }
    const markers = readCueMarkers(template, config.slot);
    if (!markers.ok) problems.push(markers.error);
    return problems;
  });
}
