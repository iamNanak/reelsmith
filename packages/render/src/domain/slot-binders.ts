import { closestKey, engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import {
  bindAnchoredText,
  type AnchoredTextConfig,
  type BindInput,
  type BindResult,
  type BoundCue,
} from './anchored-text-binder.js';
import { isObject, numberField, stringField, type JsonObject } from './lottie-json.js';

/**
 * A style's slots.schema.json says which code turns each slot into cues with an
 * `x-reelsmith` annotation on the slot property, e.g.
 *   "featured": { "type": "array", "x-reelsmith": { "binder": "anchored-text", "textLayer": "hero" } }
 * New binders are added to BINDER_NAMES and `bindOne`; the render core does not change.
 */
export type BinderConfig = AnchoredTextConfig;

const BINDER_NAMES = ['anchored-text'] as const;

function schemaInvalid(message: string, hint?: string): EngineError {
  return engineError('SLOT_SCHEMA_INVALID', message, hint);
}

function textMaxLength(property: JsonObject): number | undefined {
  const items = isObject(property.items) ? property.items : undefined;
  const properties = items !== undefined && isObject(items.properties) ? items.properties : {};
  const text = isObject(properties.text) ? properties.text : undefined;
  return text === undefined ? undefined : numberField(text, 'maxLength');
}

function anchoredText(slot: string, property: JsonObject, note: JsonObject) {
  const textLayer = stringField(note, 'textLayer');
  const maxChars = numberField(note, 'maxChars') ?? textMaxLength(property);
  if (textLayer === undefined || maxChars === undefined) {
    return err(
      schemaInvalid(
        `Slot "${slot}" (anchored-text) needs textLayer and maxChars (or text.maxLength).`,
      ),
    );
  }
  return ok({ binder: 'anchored-text', slot, textLayer, maxChars } as const);
}

function readOne(slot: string, property: JsonObject): Result<BinderConfig, EngineError> {
  const note = property['x-reelsmith'];
  const binder = isObject(note) ? stringField(note, 'binder') : undefined;
  if (!isObject(note) || binder !== 'anchored-text') {
    const guess = closestKey(binder ?? '', BINDER_NAMES);
    const hint = `Known binders: ${BINDER_NAMES.join(', ')}.${guess === undefined ? '' : ` Did you mean \`${guess}\`?`}`;
    return err(schemaInvalid(`Slot "${slot}" has unknown binder "${binder ?? ''}".`, hint));
  }
  return anchoredText(slot, property, note);
}

/** Every annotated slot in a slots.schema.json, in property order. */
export function readBinderConfigs(slotSchema: unknown): Result<BinderConfig[], EngineError> {
  const properties =
    isObject(slotSchema) && isObject(slotSchema.properties) ? slotSchema.properties : {};
  const configs: BinderConfig[] = [];
  for (const [slot, property] of Object.entries(properties)) {
    if (!isObject(property) || property['x-reelsmith'] === undefined) continue;
    const config = readOne(slot, property);
    if (!config.ok) return config;
    configs.push(config.value);
  }
  return ok(configs);
}

function bindOne(input: BindInput, config: BinderConfig): BindResult {
  return bindAnchoredText(input, config);
}

export function bindSlots(input: BindInput, configs: readonly BinderConfig[]): BindResult {
  const results = configs.map((config) => bindOne(input, config));
  const cues: BoundCue[] = results.flatMap((result) => result.cues);
  return { cues, issues: results.flatMap((result) => result.issues) };
}
