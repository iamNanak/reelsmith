import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { isNumber, keyProblem, nested, type Fail } from './caption-look.js';
import type { Size } from './geometry.js';
import {
  parsePalettes,
  parsePositions,
  type HookPalette,
  type HookPosition,
} from './hook-preset-parts.js';
import { isObject, type JsonObject } from './lottie-json.js';

/**
 * Reads a style's hooks.json (hook card presets; docs/styles/slot-contract.md, "Hook card") into a
 * HookPresetSet in the style's design pixels. Strict: unknown keys and bad values are
 * HOOKS_INVALID with the field path. Pure: the preset Lottie files are read by the adapter.
 */
type CaptionsDuringHook = 'hide' | 'show';

export interface HookPreset {
  readonly label: string;
  /** One line for agents: when to pick this preset. */
  readonly description?: string;
  /** The preset's Lottie, relative to the style folder: `hooks/<name>.json`. */
  readonly file: string;
  readonly maxLines: number;
  readonly maxChars: number;
  /** Distance between line centres in the designed 3-line case, in design pixels. */
  readonly lineStepPx: number;
  readonly defaultMs: number;
  readonly minMs: number;
  readonly maxMs: number;
  readonly captionsDuringHook: CaptionsDuringHook;
  /** In the designer's order of preference; never empty. */
  readonly positions: readonly HookPosition[];
  readonly defaultPalette: string;
  readonly palettes: Readonly<Record<string, HookPalette>>;
  /** "settled": frame 0 shows the card at the end of its entrance (a good thumbnail). */
  readonly firstFrame?: 'settled';
}

export interface HookPresetSet {
  readonly defaultPreset: string;
  readonly presets: Readonly<Record<string, HookPreset>>;
}

export interface HookPresetContext {
  readonly styleId: string;
  /** The style's design canvas (its template's w × h); positions are checked on it. */
  readonly designSize: Size;
}

/** Lead decisions (hook card plan, 10a) used when a preset leaves a field out. */
export const HOOK_DEFAULTS = {
  maxLines: 3,
  maxChars: 60,
  defaultMs: 3000,
  minMs: 1500,
  maxMs: 5000,
  captionsDuringHook: 'hide',
} as const;

const ID = /^[a-z0-9-]{1,40}$/;
const FILE = /^hooks\/[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*\.json$/;
const TOP_KEYS = ['defaultPreset', 'presets'];
const PRESET_KEYS = [
  'label',
  'description',
  'file',
  'maxLines',
  'maxChars',
  'lineStepPx',
  'defaultMs',
  'minMs',
  'maxMs',
  'captionsDuringHook',
  'positions',
  'defaultPalette',
  'palettes',
  'firstFrame',
];

function failWith(ctx: HookPresetContext): Fail {
  return (path, problem, hint) =>
    engineError(
      'HOOKS_INVALID',
      `Style "${ctx.styleId}": hooks.json ${path} ${problem}.`,
      hint ?? 'See "Hook card" in docs/styles/slot-contract.md.',
    );
}

function isInteger(value: unknown): value is number {
  return isNumber(value) && Number.isInteger(value);
}

interface IntRule {
  readonly key: keyof typeof HOOK_DEFAULTS;
  readonly min: number;
  readonly max?: number;
}

function intField(json: JsonObject, rule: IntRule, fail: Fail): Result<number, EngineError> {
  const { key, min, max } = rule;
  const value = json[key] ?? HOOK_DEFAULTS[key];
  if (isInteger(value) && value >= min && (max === undefined || value <= max)) return ok(value);
  const range =
    max === undefined ? `of at least ${String(min)}` : `from ${String(min)} to ${String(max)}`;
  return err(fail(key, `must be a whole number ${range}`));
}

interface Timing {
  readonly maxLines: number;
  readonly maxChars: number;
  readonly defaultMs: number;
  readonly minMs: number;
  readonly maxMs: number;
}

function parseTiming(json: JsonObject, fail: Fail): Result<Timing, EngineError> {
  const maxLines = intField(json, { key: 'maxLines', min: 1, max: 3 }, fail);
  if (!maxLines.ok) return maxLines;
  const maxChars = intField(json, { key: 'maxChars', min: 1, max: HOOK_DEFAULTS.maxChars }, fail);
  if (!maxChars.ok) return maxChars;
  const minMs = intField(json, { key: 'minMs', min: 1 }, fail);
  if (!minMs.ok) return minMs;
  const defaultMs = intField(json, { key: 'defaultMs', min: minMs.value }, fail);
  if (!defaultMs.ok) return defaultMs;
  const maxMs = intField(json, { key: 'maxMs', min: defaultMs.value }, fail);
  if (!maxMs.ok) return maxMs;
  return ok({
    maxLines: maxLines.value,
    maxChars: maxChars.value,
    defaultMs: defaultMs.value,
    minMs: minMs.value,
    maxMs: maxMs.value,
  });
}

type Texts = Pick<HookPreset, 'label' | 'file' | 'captionsDuringHook'> &
  Partial<Pick<HookPreset, 'description' | 'firstFrame'>>;

type Choices = Pick<HookPreset, 'captionsDuringHook'> & Partial<Pick<HookPreset, 'firstFrame'>>;

function parseChoices(json: JsonObject, fail: Fail): Result<Choices, EngineError> {
  const { firstFrame } = json;
  const captions = json.captionsDuringHook ?? HOOK_DEFAULTS.captionsDuringHook;
  if (captions !== 'hide' && captions !== 'show') {
    return err(fail('captionsDuringHook', 'must be "hide" or "show"'));
  }
  if (firstFrame === undefined) return ok({ captionsDuringHook: captions });
  if (firstFrame !== 'settled') return err(fail('firstFrame', 'must be "settled" when present'));
  return ok({ captionsDuringHook: captions, firstFrame });
}

function parseTexts(json: JsonObject, fail: Fail): Result<Texts, EngineError> {
  const { label, description, file } = json;
  if (typeof label !== 'string' || label === '') {
    return err(fail('label', 'must be a non-empty string'));
  }
  if (description !== undefined && typeof description !== 'string') {
    return err(fail('description', 'must be a string'));
  }
  if (typeof file !== 'string' || !FILE.test(file)) {
    const hint = 'For example "hooks/pills.json".';
    return err(fail('file', 'must be a .json file directly inside hooks/', hint));
  }
  const choices = parseChoices(json, fail);
  if (!choices.ok) return choices;
  const about = description === undefined ? {} : { description };
  return ok({ label, ...about, file, ...choices.value });
}

function parsePreset(
  raw: unknown,
  ctx: { fail: Fail; designSize: Size },
): Result<HookPreset, EngineError> {
  const { fail } = ctx;
  if (!isObject(raw)) return err(fail('', 'must be an object'));
  const keys = keyProblem(raw, PRESET_KEYS, fail);
  if (keys !== undefined) return err(keys);
  const texts = parseTexts(raw, fail);
  if (!texts.ok) return texts;
  const timing = parseTiming(raw, fail);
  if (!timing.ok) return timing;
  const { lineStepPx } = raw;
  if (!isNumber(lineStepPx) || lineStepPx <= 0) {
    return err(fail('lineStepPx', 'must be a number above 0 (px between line centres)'));
  }
  const positions = parsePositions(raw.positions, ctx);
  if (!positions.ok) return positions;
  const palettes = parsePalettes(raw, fail);
  if (!palettes.ok) return palettes;
  return ok({
    ...texts.value,
    ...timing.value,
    lineStepPx,
    positions: positions.value,
    ...palettes.value,
  });
}

function parseEach(presets: JsonObject, ctx: HookPresetContext) {
  const top = failWith(ctx);
  const out: Record<string, HookPreset> = {};
  for (const [id, raw] of Object.entries(presets)) {
    if (!ID.test(id)) {
      return err(top(`presets.${id}`, 'is not a valid preset id', 'Use 1–40 of a-z, 0-9 and "-".'));
    }
    const fail = nested(top, `presets.${id}.`);
    const preset = parsePreset(raw, { fail, designSize: ctx.designSize });
    if (!preset.ok) return preset;
    out[id] = preset.value;
  }
  return ok(out);
}

export function parseHookPresets(
  json: unknown,
  ctx: HookPresetContext,
): Result<HookPresetSet, EngineError> {
  const fail = failWith(ctx);
  if (!isObject(json)) return err(fail('(the file)', 'must be an object'));
  const keys = keyProblem(json, TOP_KEYS, fail);
  if (keys !== undefined) return err(keys);
  const { presets, defaultPreset } = json;
  if (!isObject(presets) || Object.keys(presets).length === 0) {
    return err(fail('presets', 'must be an object with at least one preset'));
  }
  if (typeof defaultPreset !== 'string' || !Object.hasOwn(presets, defaultPreset)) {
    return err(fail('defaultPreset', 'must name one of the keys of `presets`'));
  }
  const parsed = parseEach(presets, ctx);
  return parsed.ok ? ok({ defaultPreset, presets: parsed.value }) : parsed;
}
