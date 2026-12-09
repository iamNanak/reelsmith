import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { CAPTION_LIMITS, type TranslationDesign } from './caption-axes.js';
import {
  colorProblem,
  fontFamily,
  isNumber,
  keyProblem,
  nested,
  type CaptionLookContext,
  type Fail,
} from './caption-look.js';
import type { CaptionDesign } from './caption-paint.js';
import { minTranslationPx } from './geometry.js';
import { isObject, type JsonObject } from './lottie-json.js';

/**
 * Reads the optional `translation` block of captions.json (the base file or one preset) into a
 * TranslationDesign in the style's design pixels. No block, no design: there is no default
 * second-line look. A preset block replaces the base block whole, as treatment and highlight do.
 * Strict: unknown keys and bad values are CAPTIONS_INVALID with the field path. Pure.
 */
const REQUIRED = ['sizePx', 'lineHeight', 'gapPx', 'color'];
const KEYS = [...REQUIRED, 'maxLines', 'uppercase', 'font'];
const DEFAULT_MAX_LINES = 2;

function between(value: unknown, [lo, hi]: readonly [number, number]): value is number {
  return isNumber(value) && value >= lo && value <= hi;
}

function sizeProblem(json: JsonObject, fail: Fail, ctx: CaptionLookContext) {
  const floor = minTranslationPx(ctx.designSize.height);
  const ceiling = CAPTION_LIMITS.maxSizePx;
  if (between(json.sizePx, [floor, ceiling])) return undefined;
  const range = `from ${String(floor)} (60 px at 1920 high) to ${String(ceiling)} (px)`;
  return fail('sizePx', `must be a number ${range}`);
}

function numbersProblem(json: JsonObject, fail: Fail) {
  const [h0, h1] = CAPTION_LIMITS.translationLineHeight;
  if (!between(json.lineHeight, CAPTION_LIMITS.translationLineHeight)) {
    return fail('lineHeight', `must be a number from ${String(h0)} to ${String(h1)}`);
  }
  const [g0, g1] = CAPTION_LIMITS.translationGapPx;
  if (!between(json.gapPx, CAPTION_LIMITS.translationGapPx)) {
    return fail('gapPx', `must be a number from ${String(g0)} to ${String(g1)} (px)`);
  }
  const [l0, l1] = CAPTION_LIMITS.translationMaxLines;
  const { maxLines } = json;
  if (maxLines !== undefined && !(between(maxLines, [l0, l1]) && Number.isInteger(maxLines))) {
    return fail('maxLines', `must be a whole number from ${String(l0)} to ${String(l1)}`);
  }
  if (json.uppercase !== undefined && typeof json.uppercase !== 'boolean') {
    return fail('uppercase', 'must be true or false');
  }
  return undefined;
}

function shapeProblem(json: JsonObject, fail: Fail, ctx: CaptionLookContext) {
  const missing = REQUIRED.find((key) => !(key in json));
  if (missing !== undefined) return fail(missing, 'is required');
  return (
    sizeProblem(json, fail, ctx) ?? numbersProblem(json, fail) ?? colorProblem(json, 'color', fail)
  );
}

/** `json` is the raw value of a `translation` key; `fail` is the base or preset level. */
export function parseTranslation(
  json: unknown,
  fail: Fail,
  ctx: CaptionLookContext,
): Result<TranslationDesign | undefined, EngineError> {
  if (json === undefined) return ok(undefined);
  const inner = nested(fail, 'translation.');
  if (!isObject(json)) {
    return err(fail('translation', 'must be an object { sizePx, lineHeight, gapPx, color, … }'));
  }
  const problem = keyProblem(json, KEYS, inner) ?? shapeProblem(json, inner, ctx);
  if (problem !== undefined) return err(problem);
  const family = 'font' in json ? fontFamily(json, ctx, inner) : undefined;
  if (family !== undefined && !family.ok) return family;
  return ok({
    sizePx: json.sizePx as number,
    lineHeight: json.lineHeight as number,
    gapPx: json.gapPx as number,
    maxLines: (json.maxLines ?? DEFAULT_MAX_LINES) as 1 | 2 | 3,
    color: json.color as string,
    uppercase: json.uppercase === true,
    ...(family === undefined ? {} : { fontFamily: family.value }),
  });
}

/** The design plus its translation block (when `json` has one); the design itself when not. */
export function withTranslation(
  design: CaptionDesign,
  source: { json: JsonObject; fail: Fail; ctx: CaptionLookContext },
): Result<CaptionDesign, EngineError> {
  const found = parseTranslation(source.json.translation, source.fail, source.ctx);
  if (!found.ok) return found;
  return ok(found.value === undefined ? design : { ...design, translation: found.value });
}
