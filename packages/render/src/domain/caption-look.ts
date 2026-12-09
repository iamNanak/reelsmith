import { closestKey, engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { DEFAULT_CAPTION_DESIGN, type CaptionDesign, type CaptionStroke } from './caption-paint.js';
import { minTextPx, safeBox, type Size } from './geometry.js';
import { isObject, type JsonObject } from './lottie-json.js';

/**
 * Reads a style's captions.json (docs/styles/slot-contract.md, "Caption look") into a
 * CaptionDesign in the style's design pixels, which each canvas then scales. Strict: unknown keys and bad values are CAPTIONS_INVALID with the field path,
 * a font file that is not in the style's fonts/ folder is FONT_MISSING. Pure.
 */
export interface CaptionLookContext {
  readonly styleId: string;
  /** File names in the style's fonts/ folder, e.g. 'Anton-Regular.ttf'. */
  readonly fontFiles: readonly string[];
  /** The style's design canvas (its template's w × h); sizes and bottomY are checked on it. */
  readonly designSize: Size;
}

const REQUIRED = [
  'font',
  'sizePx',
  'lineHeight',
  'color',
  'highlightColor',
  'bottomY',
  'uppercase',
];
const KEYS = [...REQUIRED, 'emphasisColor', 'stroke', 'translation', 'defaultPreset', 'presets'];
const STROKE_KEYS = ['color', 'widthPx'];
const COLOR = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const OPAQUE_COLOR = /^#[0-9a-f]{6}$/i;
const FONT_PATH = /^fonts\/([A-Za-z0-9 _.-]+)\.(ttf|otf)$/i;
/** The base look is checked at two caption lines; both must fit inside the safe box above `bottomY`. */
const BASE_LINES = 2;

export type Fail = (path: string, problem: string, hint?: string) => EngineError;

export function failWith(ctx: CaptionLookContext): Fail {
  return (path, problem, hint) =>
    engineError(
      'CAPTIONS_INVALID',
      `Style "${ctx.styleId}": captions.json ${path} ${problem}.`,
      hint ?? 'See "Caption look" in docs/styles/slot-contract.md.',
    );
}

/** Paths sit under `prefix` (which ends in "."); an empty path names the prefix itself. */
export function nested(fail: Fail, prefix: string): Fail {
  return (path, problem, hint) =>
    fail(path === '' ? prefix.replace(/\.$/, '') : `${prefix}${path}`, problem, hint);
}

export function keyProblem(json: JsonObject, keys: readonly string[], fail: Fail) {
  const unknown = Object.keys(json).find((key) => !keys.includes(key));
  if (unknown !== undefined) {
    const guess = closestKey(unknown, keys);
    const hint =
      guess === undefined ? `Known fields: ${keys.join(', ')}.` : `Did you mean \`${guess}\`?`;
    return fail(unknown, 'is not a known field', hint);
  }
  return undefined;
}

export function colorProblem(json: JsonObject, key: string, fail: Fail) {
  const value = json[key];
  if (typeof value === 'string' && COLOR.test(value)) return undefined;
  return fail(key, 'must be a #RRGGBB or #RRGGBBAA colour');
}

/** Like colorProblem, but no alpha digits: exactly #RRGGBB. */
export function opaqueColorProblem(json: JsonObject, key: string, fail: Fail) {
  const value = json[key];
  if (typeof value === 'string' && OPAQUE_COLOR.test(value)) return undefined;
  return fail(key, 'must be an opaque #RRGGBB colour (no alpha digits)');
}

function strokeProblem(stroke: unknown, fail: Fail): EngineError | undefined {
  if (stroke === undefined) return undefined;
  if (!isObject(stroke)) return fail('stroke', 'must be an object { color, widthPx }');
  const inner = nested(fail, 'stroke.');
  const keys = keyProblem(stroke, STROKE_KEYS, inner);
  if (keys !== undefined) return keys;
  const color = colorProblem(stroke, 'color', inner);
  if (color !== undefined) return color;
  const { widthPx } = stroke;
  if (typeof widthPx === 'number' && Number.isFinite(widthPx) && widthPx >= 0) return undefined;
  return fail('stroke.widthPx', 'must be a number of 0 or more (0 means no stroke)');
}

export function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function roomAbove(room: NonNullable<Check['room']>, lineHeightPx: number): number {
  return room.lines * lineHeightPx + Math.ceil(room.extraTopPx);
}

function sizeProblem(json: JsonObject, check: Check): EngineError | undefined {
  const { fail, designSize } = check;
  const { sizePx, lineHeight, bottomY } = json;
  const minPx = minTextPx(designSize.height);
  if (!isNumber(sizePx) || sizePx < minPx) {
    return fail('sizePx', `must be a number of at least ${String(minPx)} (px)`);
  }
  if (!isNumber(lineHeight) || lineHeight <= 0) {
    return fail('lineHeight', 'must be a number above 0 (a share of sizePx)');
  }
  return bottomProblem(bottomY, Math.round(sizePx * lineHeight), check);
}

/** The bottomY values that keep the caption (its lines plus plate/pop headroom) inside the safe box. */
export function bottomRange(
  designSize: Size,
  room: NonNullable<Check['room']>,
  lineHeightPx: number,
): { readonly top: number; readonly bottom: number } {
  const box = safeBox(designSize);
  return { top: box.y + roomAbove(room, lineHeightPx), bottom: box.y + box.height };
}

function bottomProblem(bottomY: unknown, lineHeightPx: number, check: Check) {
  const room = check.room ?? { lines: BASE_LINES, extraTopPx: 0 };
  const { top, bottom } = bottomRange(check.designSize, room, lineHeightPx);
  if (!isNumber(bottomY) || bottomY < top || bottomY > bottom) {
    const range = `${String(top)} to ${String(bottom)}`;
    const what = room.lines === 1 ? 'one caption line' : 'two caption lines';
    const extra = room.extraTopPx > 0 ? ' and its plate or pop' : '';
    return check.fail('bottomY', `must keep ${what}${extra} inside the safe box (${range})`);
  }
  return undefined;
}

export interface Check {
  readonly fail: Fail;
  readonly designSize: Size;
  /** Lines the page may hold and any extra height above them (plate padding, pop headroom). */
  readonly room?: { readonly lines: number; readonly extraTopPx: number };
}

export function shapeProblem(json: JsonObject, check: Check): EngineError | undefined {
  const { fail } = check;
  const missing = REQUIRED.find((key) => !(key in json));
  if (missing !== undefined) return fail(missing, 'is required');
  const colors = ['color', 'highlightColor', ...('emphasisColor' in json ? ['emphasisColor'] : [])];
  for (const key of colors) {
    const problem = colorProblem(json, key, fail);
    if (problem !== undefined) return problem;
  }
  if (typeof json.uppercase !== 'boolean') return fail('uppercase', 'must be true or false');
  return strokeProblem(json.stroke, fail) ?? sizeProblem(json, check);
}

export function fontFamily(
  json: JsonObject,
  ctx: CaptionLookContext,
  fail: Fail = failWith(ctx),
): Result<string, EngineError> {
  const font = typeof json.font === 'string' ? json.font : '';
  const match = FONT_PATH.exec(font);
  if (match === null) {
    return err(fail('font', 'must name a .ttf or .otf file as "fonts/<file>"'));
  }
  if (ctx.fontFiles.includes(font.slice('fonts/'.length))) return ok(match[1] ?? '');
  return err(
    engineError(
      'FONT_MISSING',
      `Style "${ctx.styleId}": captions.json names ${font}, which is not in the style's fonts/ folder.`,
      'Add the font file (OFL or another allowed licence) or fix the name.',
    ),
  );
}

export function toDesign(
  json: JsonObject,
  ctx: CaptionLookContext & { family: string },
): CaptionDesign {
  const stroke = json.stroke as CaptionStroke | undefined;
  const width = stroke === undefined ? 0 : stroke.widthPx;
  const box = safeBox(ctx.designSize);
  return {
    ...DEFAULT_CAPTION_DESIGN,
    fontFamily: ctx.family,
    fontPx: json.sizePx as number,
    lineHeight: json.lineHeight as number,
    bottomInsetPx: box.y + box.height - (json.bottomY as number),
    textColor: json.color as string,
    highlightColor: json.highlightColor as string,
    ...(typeof json.emphasisColor === 'string' ? { emphasisColor: json.emphasisColor } : {}),
    ...(stroke !== undefined && width > 0
      ? { stroke: { color: stroke.color, widthPx: width } }
      : {}),
    padPx: DEFAULT_CAPTION_DESIGN.padPx + width,
    uppercase: json.uppercase as boolean,
  };
}

export function parseCaptionLook(
  json: unknown,
  ctx: CaptionLookContext,
): Result<CaptionDesign, EngineError> {
  const fail = failWith(ctx);
  if (!isObject(json)) return err(fail('(the file)', 'must be a JSON object'));
  const check = { fail, designSize: ctx.designSize };
  const problem = keyProblem(json, KEYS, fail) ?? shapeProblem(json, check);
  if (problem !== undefined) return err(problem);
  const family = fontFamily(json, ctx);
  return family.ok ? ok(toDesign(json, { ...ctx, family: family.value })) : family;
}
