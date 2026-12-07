import { closestKey, engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { isObject, objectsIn, type JsonObject } from './lottie-json.js';
import { collectSlotSites, type SlotSite } from './lottie-layers.js';

/**
 * Fills a template's slots by editing the Lottie JSON itself, so any Lottie player renders the
 * result. Only the characters and colours change here; font and animation stay as designed.
 * Before the cue loads, text-fit.ts may shrink a slot's size (and line height) so the text
 * fits its box; size never grows, and motion, position and colour never change.
 */
export interface SlotValues {
  /** `slot:<name>` → text, e.g. { hero: 'store' }. */
  readonly texts: Readonly<Record<string, string>>;
  /** `color:<name>` → '#RRGGBB'. */
  readonly colors: Readonly<Record<string, string>>;
}

type Rgb = readonly [number, number, number];

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

function parseHex(hex: string): Rgb | undefined {
  const match = HEX.exec(hex);
  if (match === null) return undefined;
  const [, r = '0', g = '0', b = '0'] = match;
  return [parseInt(r, 16) / 255, parseInt(g, 16) / 255, parseInt(b, 16) / 255];
}

function withRgb(value: unknown, rgb: Rgb): unknown {
  if (!Array.isArray(value)) return value;
  const alpha: unknown = value[3];
  return typeof alpha === 'number' ? [...rgb, alpha] : [...rgb];
}

function setColor(property: JsonObject, rgb: Rgb): void {
  if (property.a !== 1) {
    property.k = withRgb(property.k, rgb);
    return;
  }
  for (const keyframe of objectsIn(property.k)) {
    keyframe.s = withRgb(keyframe.s, rgb);
    if ('e' in keyframe) keyframe.e = withRgb(keyframe.e, rgb);
  }
}

function setText(layer: JsonObject, text: string): void {
  const document = isObject(layer.t) && isObject(layer.t.d) ? layer.t.d : undefined;
  for (const keyframe of objectsIn(document?.k)) {
    if (isObject(keyframe.s)) keyframe.s.t = text;
  }
}

function missing(kind: SlotSite['kind'], name: string, known: readonly string[]): EngineError {
  const prefix = kind === 'text' ? 'slot:' : 'color:';
  const guess = closestKey(name, known);
  const hint =
    guess === undefined
      ? `The template has: ${known.map((k) => prefix + k).join(', ') || 'none'}.`
      : `Did you mean \`${prefix}${guess}\`?`;
  return engineError(
    'TEMPLATE_SLOT_MISSING',
    `The template has no layer "${prefix}${name}".`,
    hint,
  );
}

function checkNames(sites: readonly SlotSite[], values: SlotValues): EngineError | undefined {
  const requested = [
    ...Object.keys(values.texts).map((name) => ['text', name] as const),
    ...Object.keys(values.colors).map((name) => ['color', name] as const),
  ];
  for (const [kind, name] of requested) {
    const known = sites.filter((site) => site.kind === kind).map((site) => site.name);
    if (!known.includes(name)) return missing(kind, name, [...new Set(known)]);
  }
  return undefined;
}

function badColor(values: SlotValues): EngineError | undefined {
  const bad = Object.entries(values.colors).find(([, hex]) => parseHex(hex) === undefined);
  if (bad === undefined) return undefined;
  return engineError(
    'SLOT_COLOR_INVALID',
    `Colour "${bad[1]}" for color:${bad[0]} is not a #RRGGBB hex colour.`,
    'Write colours like #C6FF00.',
  );
}

function apply(site: SlotSite, values: SlotValues): void {
  if (site.kind === 'text') {
    const text = values.texts[site.name];
    if (text !== undefined) setText(site.layer, text);
    return;
  }
  const rgb = parseHex(values.colors[site.name] ?? '');
  if (rgb !== undefined) setColor(site.property, rgb);
}

/** Returns a filled copy of `template`; the input is never changed. */
export function injectSlots(template: unknown, values: SlotValues): Result<unknown, EngineError> {
  const copy = structuredClone(template);
  const sites = collectSlotSites(copy);
  if (!sites.ok) return sites;
  const problem = checkNames(sites.value, values) ?? badColor(values);
  if (problem !== undefined) return err(problem);
  for (const site of sites.value) apply(site, values);
  return ok(copy);
}
