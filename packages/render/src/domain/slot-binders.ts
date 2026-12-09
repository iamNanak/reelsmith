import { closestKey, engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { ANCHORED_TEXT_BINDER } from './anchored-text-binder.js';
import { readPlacement } from './cue-placement.js';
import { HOOK_BINDER } from './hook-binder.js';
import type { BindInput, BindResult, BinderConfig, BoundCue, SlotBinder } from './binder.js';
import { isObject, stringField, type JsonObject } from './lottie-json.js';
import type { TextFitRule } from './text-fit.js';

/**
 * A style's slots.schema.json says which binder turns each slot into cues with an
 * `x-reelsmith` annotation on the slot property, e.g.
 *   "featured": { "type": "array", "x-reelsmith": { "binder": "anchored-text", "textLayer": "hero" } }
 * Binders are registered, not switched on (open/closed): a new binder is a new module plus one
 * line in BUILTIN_BINDERS; the template check, preparation and the render core never change.
 */
const BUILTIN_BINDERS: readonly SlotBinder[] = [ANCHORED_TEXT_BINDER, HOOK_BINDER];

function schemaInvalid(message: string, hint?: string): EngineError {
  return engineError('SLOT_SCHEMA_INVALID', message, hint);
}

function unknownBinder(slot: string, name: string, binders: readonly SlotBinder[]): EngineError {
  const names = binders.map((binder) => binder.name);
  const guess = closestKey(name, names);
  const hint = `Known binders: ${names.join(', ')}.${guess === undefined ? '' : ` Did you mean \`${guess}\`?`}`;
  return schemaInvalid(`Slot "${slot}" has unknown binder "${name}".`, hint);
}

const FIT_FIELDS = ['fitWidthPx', 'minSizePx'] as const;

/** The optional fit fields any binder's note may carry: positive numbers when present. */
function readFit(slot: string, note: JsonObject): Result<TextFitRule | undefined, EngineError> {
  const fit: Record<string, number> = {};
  for (const field of FIT_FIELDS) {
    const value = note[field];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      return err(schemaInvalid(`Slot "${slot}": x-reelsmith.${field} must be a number above 0.`));
    }
    fit[field] = value;
  }
  return ok(Object.keys(fit).length === 0 ? undefined : fit);
}

function readOne(
  slot: string,
  property: JsonObject,
  binders: readonly SlotBinder[],
): Result<BinderConfig, EngineError> {
  const note = property['x-reelsmith'];
  const name = isObject(note) ? stringField(note, 'binder') : undefined;
  const binder = binders.find((candidate) => candidate.name === name);
  if (!isObject(note) || binder === undefined) {
    return err(unknownBinder(slot, name ?? '', binders));
  }
  const config = binder.readConfig(slot, property, note);
  const fit = readFit(slot, note);
  const placement = readPlacement(slot, note);
  if (!config.ok) return config;
  if (!fit.ok) return fit;
  if (!placement.ok) return placement;
  return ok({
    ...config.value,
    ...(fit.value === undefined ? {} : { fit: fit.value }),
    ...(placement.value === undefined ? {} : { placement: placement.value }),
  });
}

/** Every annotated slot in a slots.schema.json, in property order. */
export function readBinderConfigs(
  slotSchema: unknown,
  binders: readonly SlotBinder[] = BUILTIN_BINDERS,
): Result<BinderConfig[], EngineError> {
  const properties =
    isObject(slotSchema) && isObject(slotSchema.properties) ? slotSchema.properties : {};
  const configs: BinderConfig[] = [];
  for (const [slot, property] of Object.entries(properties)) {
    if (!isObject(property) || property['x-reelsmith'] === undefined) continue;
    const config = readOne(slot, property, binders);
    if (!config.ok) return config;
    configs.push(config.value);
  }
  return { ok: true, value: configs };
}

/** Runs each config's binder over the plan's slots. A config with no binder binds nothing. */
export function bindSlots(
  input: BindInput,
  configs: readonly BinderConfig[],
  binders: readonly SlotBinder[] = BUILTIN_BINDERS,
): BindResult {
  const results = configs.map(
    (config) =>
      binders.find((binder) => binder.name === config.binder)?.bind(input, config) ?? {
        cues: [],
        issues: [],
      },
  );
  const cues: BoundCue[] = results.flatMap((result) => result.cues);
  return { cues, issues: results.flatMap((result) => result.issues) };
}
