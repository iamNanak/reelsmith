import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { boxSites, type BoxSite } from './lottie-box.js';
import { isObject, objectsIn, stringField, type JsonObject } from './lottie-json.js';

/**
 * Finds the parts of a designer's Lottie the engine may change, by name (see
 * docs/styles/slot-contract.md): `slot:<name>` text layers, `color:<name>` fills or Fill
 * effects and `box:<name>` plate rectangles (lottie-box.ts), at the top level and inside
 * precomps. Everything else is never touched.
 */
export type SlotSite =
  | { readonly kind: 'text'; readonly name: string; readonly layer: JsonObject }
  | { readonly kind: 'color'; readonly name: string; readonly property: JsonObject }
  | BoxSite;

export interface TemplateSlots {
  readonly texts: readonly string[];
  readonly colors: readonly string[];
  readonly boxes: readonly string[];
}

const TEXT_LAYER = 5;
const COLOR_PARAM = 2;
const NAME = /^[a-z0-9-]+$/;

function invalid(message: string, hint?: string): EngineError {
  return engineError('TEMPLATE_INVALID', message, hint);
}

/** Root layers plus every precomp's layers (nested precomps also live in `assets`). */
function layerLists(root: JsonObject): JsonObject[][] {
  const precomps = objectsIn(root.assets).filter((asset) => Array.isArray(asset.layers));
  return [objectsIn(root.layers), ...precomps.map((asset) => objectsIn(asset.layers))];
}

function prefixed(object: JsonObject, prefix: string): string | undefined {
  const name = stringField(object, 'nm');
  return name?.startsWith(prefix) === true ? name.slice(prefix.length) : undefined;
}

function fillSites(shapes: readonly JsonObject[]): SlotSite[] {
  return shapes.flatMap((shape): SlotSite[] => {
    if (shape.ty === 'gr') return fillSites(objectsIn(shape.it));
    const name = prefixed(shape, 'color:');
    if (shape.ty !== 'fl' || name === undefined || !isObject(shape.c)) return [];
    return [{ kind: 'color', name, property: shape.c }];
  });
}

function effectSites(effects: readonly JsonObject[]): SlotSite[] {
  return effects.flatMap((effect) => {
    const name = prefixed(effect, 'color:');
    if (name === undefined) return [];
    const params = objectsIn(effect.ef).filter((param) => param.ty === COLOR_PARAM);
    return params.flatMap((param): SlotSite[] =>
      isObject(param.v) ? [{ kind: 'color', name, property: param.v }] : [],
    );
  });
}

function textSite(layer: JsonObject): Result<SlotSite[], EngineError> {
  const name = prefixed(layer, 'slot:');
  if (name === undefined) return ok([]);
  if (layer.ty !== TEXT_LAYER) {
    return err(invalid(`Layer "slot:${name}" is not a text layer.`, 'Use a text layer for slots.'));
  }
  return ok([{ kind: 'text', name, layer }]);
}

function layerSites(layer: JsonObject): Result<SlotSite[], EngineError> {
  const text = textSite(layer);
  if (!text.ok) return text;
  const box = boxSites(layer);
  if (!box.ok) return box;
  const sites = [...text.value, ...box.value, ...fillSites(objectsIn(layer.shapes))];
  return ok([...sites, ...effectSites(objectsIn(layer.ef))]);
}

function checkDocument(root: unknown): Result<JsonObject, EngineError> {
  if (!isObject(root) || !Array.isArray(root.layers)) {
    return err(invalid('template.json is not a Lottie document (no layers).'));
  }
  if (objectsIn(root.chars).length > 0) {
    return err(
      engineError(
        'TEMPLATE_GLYPHS_EMBEDDED',
        'template.json stores text as glyph shapes, so its words cannot be replaced.',
        'Re-export with glyphs off (Bodymovin: untick "Glyphs") and ship the font in fonts/.',
      ),
    );
  }
  return ok(root);
}

function badName(sites: readonly SlotSite[]): SlotSite | undefined {
  return sites.find((site) => !NAME.test(site.name));
}

/** Every replaceable place in the template, or why the template cannot be used. */
export function collectSlotSites(root: unknown): Result<SlotSite[], EngineError> {
  const document = checkDocument(root);
  if (!document.ok) return document;
  const sites: SlotSite[] = [];
  for (const layer of layerLists(document.value).flat()) {
    const found = layerSites(layer);
    if (!found.ok) return found;
    sites.push(...found.value);
  }
  const bad = badName(sites);
  if (bad !== undefined) {
    return err(invalid(`Slot name "${bad.name}" may only use a-z, 0-9 and dashes.`));
  }
  return ok(sites);
}

function uniqueNames(sites: readonly SlotSite[], kind: SlotSite['kind']): string[] {
  return [...new Set(sites.filter((site) => site.kind === kind).map((site) => site.name))];
}

export function findTemplateSlots(root: unknown): Result<TemplateSlots, EngineError> {
  const sites = collectSlotSites(root);
  if (!sites.ok) return sites;
  return ok({
    texts: uniqueNames(sites.value, 'text'),
    colors: uniqueNames(sites.value, 'color'),
    boxes: uniqueNames(sites.value, 'box'),
  });
}
