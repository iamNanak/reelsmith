import { engineError, type EngineError } from '@reelsmith/schema';
import type { HookPreset } from './hook-presets.js';
import { findTemplateSlots } from './lottie-layers.js';
import { readCueMarkers } from './lottie-markers.js';

/** The marker group a hook Lottie names its phases with: `hook.in`, `hook.hold`, `hook.out`. */
const HOOK_MARKER_GROUP = 'hook';

export interface HookTemplateCheck {
  readonly styleId: string;
  readonly presetId: string;
  readonly preset: HookPreset;
}

function withFile(error: EngineError, check: HookTemplateCheck): EngineError {
  const where = `Style "${check.styleId}": ${check.preset.file} (hook preset "${check.presetId}")`;
  return engineError(error.code, `${where}: ${error.message}`, error.hint);
}

function slotMissing(layer: string, check: HookTemplateCheck): EngineError {
  return withFile(
    engineError(
      'TEMPLATE_SLOT_MISSING',
      `has no layer "${layer}".`,
      'Hook Lotties need text layers slot:line-1 up to slot:line-<maxLines> and a color:<name> layer for every palette key.',
    ),
    check,
  );
}

/** The first required layer the template lacks: a line slot, then a palette colour. */
function missingLayer(
  slots: { readonly texts: readonly string[]; readonly colors: readonly string[] },
  preset: HookPreset,
): string | undefined {
  const lines = Array.from({ length: preset.maxLines }, (_, index) => `line-${String(index + 1)}`);
  const line = lines.find((name) => !slots.texts.includes(name));
  if (line !== undefined) return `slot:${line}`;
  const palettes = Object.values(preset.palettes);
  const colour = palettes
    .flatMap((palette) => Object.keys(palette))
    .find((name) => !slots.colors.includes(name));
  return colour === undefined ? undefined : `color:${colour}`;
}

/**
 * Checks a hook preset's Lottie: a usable template, text layers `slot:line-1..maxLines`,
 * `hook.in/hold/out` markers in order, and a `color:` layer for every palette key.
 * TEMPLATE_INVALID or TEMPLATE_SLOT_MISSING, with the file and preset named; undefined when fine.
 */
export function checkHookTemplate(
  template: unknown,
  check: HookTemplateCheck,
): EngineError | undefined {
  const slots = findTemplateSlots(template);
  if (!slots.ok) return withFile(slots.error, check);
  const layer = missingLayer(slots.value, check.preset);
  if (layer !== undefined) return slotMissing(layer, check);
  const markers = readCueMarkers(template, HOOK_MARKER_GROUP);
  return markers.ok ? undefined : withFile(markers.error, check);
}
