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

/** HOOKS_INVALID when a palette leaves out one of the template's `color:` layers. */
function uncoveredColour(colors: readonly string[], check: HookTemplateCheck) {
  for (const [name, palette] of Object.entries(check.preset.palettes)) {
    const left = colors.find((colour) => !Object.hasOwn(palette, colour));
    if (left === undefined) continue;
    const path = `presets.${check.presetId}.palettes.${name}`;
    return engineError(
      'HOOKS_INVALID',
      `Style "${check.styleId}": hooks.json ${path} has no colour for color:${left}, which ${check.preset.file} uses.`,
      'Every palette maps every color:<name> layer of its preset (docs/styles/slot-contract.md, "Hook card").',
    );
  }
  return undefined;
}

/**
 * Checks a hook preset's Lottie: a usable template, text layers `slot:line-1..maxLines`,
 * `hook.in/hold/out` markers in order, a `color:` layer for every palette key, and a colour in
 * every palette for every `color:` layer. TEMPLATE_INVALID, TEMPLATE_SLOT_MISSING or
 * HOOKS_INVALID, with the file and preset named; undefined when fine.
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
  if (!markers.ok) return withFile(markers.error, check);
  return uncoveredColour(slots.value.colors, check);
}
