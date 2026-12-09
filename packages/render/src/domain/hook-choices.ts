import { closestKey, err, ok, type PlanIssue, type Result } from '@reelsmith/schema';
import type { HookPreset, HookPresetSet } from './hook-presets.js';
import type { HookSlot } from './hook-slot.js';

/**
 * Resolves the plan's hook names against the style's hooks.json (decision 0013): the preset
 * (else the style's default), the palette (else the preset's default; "captions" = the default
 * palette with its accent, else plate, colour replaced by the caption highlight) and the
 * position ("auto" when absent). Unknown names are errors with a did-you-mean and the list.
 */
export const CAPTIONS_PALETTE = 'captions';
export const AUTO_POSITION = 'auto';

/** Palette keys "captions" may recolour, in order: the first one the default palette has. */
const CAPTION_KEYS = ['accent', 'plate'] as const;

interface Unknown {
  readonly code: string;
  readonly path: string;
  readonly what: string;
  readonly name: string;
  readonly known: readonly string[];
}

function unknownName(input: Unknown): PlanIssue {
  const guess = closestKey(input.name, input.known);
  const list = `Known ${input.what}s: ${input.known.join(', ') || 'none'}.`;
  return {
    severity: 'error',
    code: input.code,
    path: input.path,
    message: `There is no hook ${input.what} "${input.name}".`,
    hint: guess === undefined ? list : `Did you mean \`${guess}\`? ${list}`,
  };
}

export interface ChosenPreset {
  readonly id: string;
  readonly preset: HookPreset;
}

export function choosePreset(
  hooks: HookPresetSet | undefined,
  hook: HookSlot,
  base: string,
): Result<ChosenPreset, PlanIssue> {
  const presets = hooks?.presets ?? {};
  const id = hook.preset ?? hooks?.defaultPreset ?? '';
  const preset = presets[id];
  if (preset !== undefined) return ok({ id, preset });
  const known = Object.keys(presets);
  const path = hook.preset === undefined ? base : `${base}.preset`;
  const issue = unknownName({ code: 'HOOK_PRESET_UNKNOWN', path, what: 'preset', name: id, known });
  if (hooks !== undefined) return err(issue);
  return err({ ...issue, message: 'This style has no hook presets (no hooks.json).' });
}

export interface ChosenPalette {
  readonly name: string;
  readonly colors: Readonly<Record<string, string>>;
}

function captionsPalette(
  preset: HookPreset,
  highlight: string,
  path: string,
): Result<ChosenPalette, PlanIssue> {
  const base = preset.palettes[preset.defaultPalette] ?? {};
  const key = CAPTION_KEYS.find((candidate) => Object.hasOwn(base, candidate));
  if (key === undefined) {
    return err({
      severity: 'error',
      code: 'HOOK_PALETTE_UNKNOWN',
      path,
      message: 'This hook preset has no accent or plate colour, so it cannot match the captions.',
      hint: `Pick one of its palettes: ${Object.keys(preset.palettes).join(', ')}.`,
    });
  }
  // A caption colour may carry alpha (#RRGGBBAA); a hook palette colour is opaque.
  const colors = { ...base, [key]: highlight.slice(0, 7) };
  return ok({ name: CAPTIONS_PALETTE, colors });
}

export function choosePalette(
  chosen: ChosenPreset,
  hook: HookSlot,
  context: { base: string; highlight: string },
): Result<ChosenPalette, PlanIssue> {
  const { preset } = chosen;
  const path = `${context.base}.palette`;
  const name = hook.palette ?? preset.defaultPalette;
  if (name === CAPTIONS_PALETTE) return captionsPalette(preset, context.highlight, path);
  const colors = preset.palettes[name];
  if (colors !== undefined) return ok({ name, colors });
  const known = [...Object.keys(preset.palettes), CAPTIONS_PALETTE];
  return err(unknownName({ code: 'HOOK_PALETTE_UNKNOWN', path, what: 'palette', name, known }));
}

export function choosePosition(
  chosen: ChosenPreset,
  hook: HookSlot,
  base: string,
): Result<string, PlanIssue> {
  const name = hook.position ?? AUTO_POSITION;
  const known = [AUTO_POSITION, ...chosen.preset.positions.map((position) => position.name)];
  if (known.includes(name)) return ok(name);
  const path = `${base}.position`;
  return err(unknownName({ code: 'HOOK_POSITION_UNKNOWN', path, what: 'position', name, known }));
}
