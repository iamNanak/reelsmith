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
const KEYS = [...REQUIRED, 'emphasisColor', 'stroke'];
const STROKE_KEYS = ['color', 'widthPx'];
const COLOR = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const FONT_PATH = /^fonts\/([A-Za-z0-9 _.-]+)\.(ttf|otf)$/i;
/** At most two caption lines; both must fit inside the safe box above `bottomY`. */
const MAX_LINES = 2;

type Fail = (path: string, problem: string, hint?: string) => EngineError;

function failWith(ctx: CaptionLookContext): Fail {
  return (path, problem, hint) =>
    engineError(
      'CAPTIONS_INVALID',
      `Style "${ctx.styleId}": captions.json ${path} ${problem}.`,
      hint ?? 'See "Caption look" in docs/styles/slot-contract.md.',
    );
}

function nested(fail: Fail, prefix: string): Fail {
  return (path, problem, hint) => fail(`${prefix}${path}`, problem, hint);
}

function keyProblem(json: JsonObject, keys: readonly string[], fail: Fail) {
  const unknown = Object.keys(json).find((key) => !keys.includes(key));
  if (unknown !== undefined) {
    const guess = closestKey(unknown, keys);
    const hint =
      guess === undefined ? `Known fields: ${keys.join(', ')}.` : `Did you mean \`${guess}\`?`;
    return fail(unknown, 'is not a known field', hint);
  }
  return undefined;
}

function colorProblem(json: JsonObject, key: string, fail: Fail) {
  const value = json[key];
  if (typeof value === 'string' && COLOR.test(value)) return undefined;
  return fail(key, 'must be a #RRGGBB or #RRGGBBAA colour');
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

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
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
  const box = safeBox(designSize);
  const top = box.y + MAX_LINES * Math.round(sizePx * lineHeight);
  const bottom = box.y + box.height;
  if (!isNumber(bottomY) || bottomY < top || bottomY > bottom) {
    const range = `${String(top)} to ${String(bottom)}`;
    return fail('bottomY', `must keep two caption lines inside the safe box (${range})`);
  }
  return undefined;
}

interface Check {
  readonly fail: Fail;
  readonly designSize: Size;
}

function shapeProblem(json: JsonObject, check: Check): EngineError | undefined {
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

function fontFamily(json: JsonObject, ctx: CaptionLookContext): Result<string, EngineError> {
  const font = typeof json.font === 'string' ? json.font : '';
  const match = FONT_PATH.exec(font);
  if (match === null) {
    return err(failWith(ctx)('font', 'must name a .ttf or .otf file as "fonts/<file>"'));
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

function toDesign(json: JsonObject, ctx: CaptionLookContext & { family: string }): CaptionDesign {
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
