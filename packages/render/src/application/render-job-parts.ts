import { readBinderConfigs } from '../domain/slot-binders.js';
import type { TextFitRule } from '../domain/text-fit.js';
import type { RenderScene } from './render-scene.js';

/** Slot text layer → how it shrinks to fit (from the binders' x-reelsmith fit fields). */
export function fitRules(slotSchema: unknown): Record<string, TextFitRule> {
  const configs = readBinderConfigs(slotSchema);
  const rules: Record<string, TextFitRule> = {};
  for (const config of configs.ok ? configs.value : []) {
    if (config.fit !== undefined) rules[config.textLayer] = config.fit;
  }
  return rules;
}

/** Families the visuals' themes name; each must be installed before anything is drawn. */
export function themeFamilies(scene: RenderScene): string[] {
  const themes = (scene.visuals?.scheduled ?? []).map((visual) => visual.theme.fonts);
  return themes.flatMap((fonts) =>
    [fonts?.display?.family, fonts?.body?.family].filter((f): f is string => f !== undefined),
  );
}
