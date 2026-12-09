import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { isNumber, nested, type Fail } from './caption-look.js';
import type { Size } from './geometry.js';
import { isObject, type JsonObject } from './lottie-json.js';

/** The positions and palettes of a hooks.json preset (see hook-presets.ts). Pure. */

/** A suggested place for the hook: the y of the text block's centre, in design pixels. */
export interface HookPosition {
  readonly name: string;
  readonly y: number;
}

/** `color:<name>` layer name → '#RRGGBB'. */
export type HookPalette = Readonly<Record<string, string>>;

const ID = /^[a-z0-9-]{1,40}$/;
const POSITION_NAME = /^[a-z][a-z0-9-]{0,39}$/;
const COLOR_NAME = /^[a-z0-9-]+$/;
const OPAQUE_COLOR = /^#[0-9a-f]{6}$/i;
/** "auto" asks the engine to choose, so it cannot name a designed position. */
const RESERVED_POSITIONS = ['auto'];

export function parsePositions(
  raw: unknown,
  ctx: { fail: Fail; designSize: Size },
): Result<HookPosition[], EngineError> {
  const { fail, designSize } = ctx;
  if (!isObject(raw) || Object.keys(raw).length === 0) {
    return err(fail('positions', 'must be an object with at least one named y value'));
  }
  const out: HookPosition[] = [];
  for (const [name, y] of Object.entries(raw)) {
    if (!POSITION_NAME.test(name) || RESERVED_POSITIONS.includes(name)) {
      const hint = 'Start with a-z, then a-z, 0-9 or "-"; "auto" is reserved.';
      return err(fail(`positions.${name}`, 'is not a valid position name', hint));
    }
    if (!isNumber(y) || y < 0 || y > designSize.height) {
      const range = `0 to ${String(designSize.height)}`;
      return err(fail(`positions.${name}`, `must be a y in design pixels (${range})`));
    }
    out.push({ name, y });
  }
  return ok(out);
}

function parsePalette(raw: unknown, fail: Fail): Result<HookPalette, EngineError> {
  if (!isObject(raw) || Object.keys(raw).length === 0) {
    return err(fail('', 'must map at least one color:<name> layer to a colour'));
  }
  for (const [layer, hex] of Object.entries(raw)) {
    if (!COLOR_NAME.test(layer)) {
      return err(fail(layer, 'is not a color layer name', 'Use a-z, 0-9 and "-" (no "color:").'));
    }
    if (typeof hex !== 'string' || !OPAQUE_COLOR.test(hex)) {
      return err(fail(layer, 'must be an opaque #RRGGBB colour'));
    }
  }
  return ok(raw as HookPalette);
}

export interface Palettes {
  readonly defaultPalette: string;
  readonly palettes: Readonly<Record<string, HookPalette>>;
}

export function parsePalettes(json: JsonObject, fail: Fail): Result<Palettes, EngineError> {
  const { palettes, defaultPalette } = json;
  if (!isObject(palettes) || Object.keys(palettes).length === 0) {
    return err(fail('palettes', 'must be an object with at least one palette'));
  }
  const out: Record<string, HookPalette> = {};
  for (const [name, raw] of Object.entries(palettes)) {
    if (!ID.test(name)) {
      return err(
        fail(`palettes.${name}`, 'is not a valid palette name', 'Use 1–40 of a-z, 0-9 and "-".'),
      );
    }
    const palette = parsePalette(raw, nested(fail, `palettes.${name}.`));
    if (!palette.ok) return palette;
    out[name] = palette.value;
  }
  if (typeof defaultPalette !== 'string' || !Object.hasOwn(out, defaultPalette)) {
    return err(fail('defaultPalette', 'must name one of the keys of `palettes`'));
  }
  return ok({ defaultPalette, palettes: out });
}
