import { err, ok } from '@reelsmith/schema';
import type { BrollFitLook, BrollOverlayLook, BrollStyle } from './broll-style-types.js';
import {
  failWith,
  numberIn,
  objectAt,
  parseCard,
  parseTransitions,
  type Ctx,
  type Parsed,
} from './broll-style-parts.js';
import { keyProblem, nested, type Fail } from './caption-look.js';
import { isObject, type JsonObject } from './lottie-json.js';

/**
 * Reads a style's broll.json (B-roll motion and looks; docs/styles/slot-contract.md, "B-roll
 * (broll.json)") into a BrollStyle in the style's design pixels. Strict: unknown keys and bad
 * values are BROLL_STYLE_INVALID with the field path. Transitions are numbers the engine
 * interpolates; no animation code lives here.
 */
export type {
  BrollCardLook,
  BrollFitLook,
  BrollMotionValues,
  BrollOverlayLook,
  BrollStyle,
  BrollTransition,
} from './broll-style-types.js';
export { BROLL_CANVASES, BROLL_STYLE_DEFAULTS } from './broll-style-types.js';

const TOP_KEYS = ['defaultTransition', 'transitions', 'card', 'overlay', 'fit', 'guide', 'note'];
const OVERLAY_KEYS = ['widthPx', 'heightPx', 'marginPx', 'radiusPx', 'align'];

function parseOverlay(json: JsonObject, top: Fail): Parsed<BrollOverlayLook> {
  const object = objectAt(json, 'overlay', { keys: OVERLAY_KEYS, fail: top });
  if (!object.ok) return object;
  const fail = nested(top, 'overlay.');
  const sizes = {} as Record<'widthPx' | 'heightPx' | 'marginPx' | 'radiusPx', number>;
  for (const key of ['widthPx', 'heightPx', 'marginPx', 'radiusPx'] as const) {
    const checked = numberIn(object.value, key, { min: key === 'marginPx' ? 0 : 1, fail });
    if (!checked.ok) return checked;
    sizes[key] = checked.value;
  }
  const { align } = object.value;
  if (align !== 'left' && align !== 'right') {
    return err(fail('align', 'must be "left" or "right"'));
  }
  return ok({ ...sizes, align });
}

function parseFit(json: JsonObject, top: Fail): Parsed<BrollFitLook> {
  const object = objectAt(json, 'fit', { keys: ['blurPx', 'darken'], fail: top });
  if (!object.ok) return object;
  const fail = nested(top, 'fit.');
  const blurPx = numberIn(object.value, 'blurPx', { min: 0, fail });
  if (!blurPx.ok) return blurPx;
  const darken = numberIn(object.value, 'darken', { min: 0, max: 1, fail });
  return darken.ok ? ok({ blurPx: blurPx.value, darken: darken.value }) : darken;
}

function parseLooks(json: JsonObject, fail: Fail) {
  const card = parseCard(json, fail);
  if (!card.ok) return card;
  const overlay = parseOverlay(json, fail);
  if (!overlay.ok) return overlay;
  const fit = parseFit(json, fail);
  return fit.ok ? ok({ card: card.value, overlay: overlay.value, fit: fit.value }) : fit;
}

function parseNames(json: JsonObject, fail: Fail) {
  const { guide, defaultTransition } = json;
  if (guide !== undefined && typeof guide !== 'string') {
    return err(fail('guide', 'must be a string'));
  }
  const transitions = parseTransitions(json, fail);
  if (!transitions.ok) return transitions;
  if (
    typeof defaultTransition !== 'string' ||
    !Object.hasOwn(transitions.value, defaultTransition)
  ) {
    return err(fail('defaultTransition', 'must name one of the keys of `transitions`'));
  }
  const about = guide === undefined ? {} : { guide };
  return ok({ defaultTransition, transitions: transitions.value, ...about });
}

export function parseBrollStyle(json: unknown, ctx: Ctx): Parsed<BrollStyle> {
  const fail = failWith(ctx);
  if (!isObject(json)) return err(fail('(the file)', 'must be an object'));
  const keys = keyProblem(json, TOP_KEYS, fail);
  if (keys !== undefined) return err(keys);
  const names = parseNames(json, fail);
  if (!names.ok) return names;
  const looks = parseLooks(json, fail);
  return looks.ok ? ok({ ...names.value, ...looks.value }) : looks;
}
