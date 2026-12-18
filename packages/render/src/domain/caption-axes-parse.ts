import { closestKey, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import {
  CAPTION_LIMITS,
  DEFAULT_SHAPE_MS,
  PILL_SHAPES,
  POP_CURVES,
  POP_SPACINGS,
  type Highlight,
  type LineRule,
  type PillShape,
  type Treatment,
} from './caption-axes.js';
import {
  inRange,
  parseBuild,
  parseGlow,
  parseMarker,
  rangeProblem,
} from './caption-axes-motion.js';
import { isNumber, keyProblem, nested, opaqueColorProblem, type Fail } from './caption-look.js';
import { isObject, type JsonObject } from './lottie-json.js';

/**
 * Reads the three axes of a captions.json preset (lines, treatment, highlight). `fail` already
 * carries the preset's path prefix; `path` is the axis field name. Pure.
 */
const TREATMENTS = ['none', 'soft', 'strong', 'outline', 'glow', 'box'];
const HIGHLIGHTS = [
  'none',
  'colour',
  'box',
  'karaoke',
  'pop',
  'reveal',
  'keyword',
  'fill',
  'marker',
  'build',
];
const BOX_SHAPES = ['line', 'block', 'word'];

function nestedFail(fail: Fail, path: string): Fail {
  return nested(fail, `${path}.`);
}

function kindOf(json: unknown, known: readonly string[], inner: Fail) {
  if (!isObject(json)) return err(inner('', 'must be an object with a `kind`'));
  const { kind } = json;
  if (typeof kind === 'string' && known.includes(kind)) return ok({ json, kind });
  const guess = typeof kind === 'string' ? closestKey(kind, known) : undefined;
  const hint =
    guess === undefined ? `Known kinds: ${known.join(', ')}.` : `Did you mean \`${guess}\`?`;
  return err(inner('kind', 'is not a known kind', hint));
}

export function parseLineRule(
  json: unknown,
  path: string,
  fail: Fail,
): Result<LineRule, EngineError> {
  if (json === 'word') return ok({ kind: 'word' });
  const inner = nestedFail(fail, path);
  if (!isObject(json)) return err(fail(path, 'must be "word" or an object { max, chars }'));
  const problem = keyProblem(json, ['max', 'chars'], inner);
  if (problem !== undefined) return err(problem);
  const { max, chars } = json;
  const [lo, hi] = CAPTION_LIMITS.lineMax;
  if (!inRange(max, CAPTION_LIMITS.lineMax) || !Number.isInteger(max)) {
    return err(fail(`${path}.max`, `must be a whole number from ${String(lo)} to ${String(hi)}`));
  }
  if (!inRange(chars, CAPTION_LIMITS.chars) || !Number.isInteger(chars)) {
    const [c0, c1] = CAPTION_LIMITS.chars;
    return err(fail(`${path}.chars`, `must be a whole number from ${String(c0)} to ${String(c1)}`));
  }
  return ok({ kind: 'lines', max: max as 1 | 2, chars });
}

function parseBox(json: JsonObject, inner: Fail): Result<Treatment, EngineError> {
  const problem = keyProblem(json, ['kind', 'shape', 'color', 'radiusPx', 'padX', 'padY'], inner);
  if (problem !== undefined) return err(problem);
  const { shape, color } = json;
  if (typeof shape !== 'string' || !BOX_SHAPES.includes(shape)) {
    return err(inner('shape', 'must be "line", "block" or "word"'));
  }
  const bad = opaqueColorProblem(json, 'color', inner);
  if (bad !== undefined) return err(bad);
  for (const key of ['radiusPx', 'padX', 'padY']) {
    const value = json[key];
    if (!isNumber(value) || value < 0) {
      return err(inner(key, 'must be a number of 0 or more (px)'));
    }
  }
  const { radiusPx, padX, padY } = json as Record<string, number>;
  return ok({ kind: 'box', shape, color: color as string, radiusPx, padX, padY } as Treatment);
}

export function parseTreatment(
  json: unknown,
  path: string,
  fail: Fail,
): Result<Treatment, EngineError> {
  const inner = nestedFail(fail, path);
  const found = kindOf(json, TREATMENTS, inner);
  if (!found.ok) return found;
  const { json: obj, kind } = found.value;
  if (kind === 'box') return parseBox(obj, inner);
  if (kind === 'glow') return parseGlow(obj, inner);
  const problem = keyProblem(obj, ['kind'], inner);
  if (problem !== undefined) return err(problem);
  return ok({ kind } as Treatment);
}

function oneOf<T>(value: unknown, known: readonly T[]): value is T {
  return known.some((item) => item === value);
}

function parsePop(json: JsonObject, inner: Fail): Result<Highlight, EngineError> {
  const problem = keyProblem(json, ['kind', 'scale', 'ms', 'spacing', 'curve'], inner);
  if (problem !== undefined) return err(problem);
  const { scale, ms, spacing, curve } = json;
  if (spacing !== undefined && !oneOf(spacing, POP_SPACINGS)) {
    return err(inner('spacing', 'must be "keep" or "full"'));
  }
  if (curve !== undefined && !oneOf(curve, POP_CURVES)) {
    return err(inner('curve', 'must be "bump" or "slam"'));
  }
  const [s0, s1] = CAPTION_LIMITS.popScale;
  if (!inRange(scale, CAPTION_LIMITS.popScale)) {
    return err(inner('scale', `must be a number from ${String(s0)} to ${String(s1)}`));
  }
  const [m0, m1] = CAPTION_LIMITS.popMs;
  if (!inRange(ms, CAPTION_LIMITS.popMs)) {
    return err(inner('ms', `must be a number from ${String(m0)} to ${String(m1)} (ms)`));
  }
  return ok({
    kind: 'pop',
    scale,
    ms,
    ...(spacing === undefined ? {} : { spacing }),
    ...(curve === undefined ? {} : { curve }),
  });
}

/** A keyword pill's optional shape and grow-in `ms`; `ms` alone has nothing to time. */
function pillShape(
  json: JsonObject,
  inner: Fail,
): Result<{ shape?: PillShape; ms?: number }, EngineError> {
  const { shape, ms } = json;
  if (shape === undefined) {
    return ms === undefined ? ok({}) : err(inner('ms', 'is only read with a `shape`'));
  }
  if (!oneOf(shape, PILL_SHAPES)) {
    const guess = typeof shape === 'string' ? closestKey(shape, PILL_SHAPES) : undefined;
    const hint =
      guess === undefined
        ? `Known shapes: ${PILL_SHAPES.join(', ')}.`
        : `Did you mean \`${guess}\`?`;
    return err(inner('shape', 'is not a known shape', hint));
  }
  if (ms === undefined) return ok({ shape, ms: DEFAULT_SHAPE_MS });
  const bad = rangeProblem(json, 'ms', { range: CAPTION_LIMITS.shapeMs, unit: 'ms', fail: inner });
  return bad === undefined ? ok({ shape, ms: ms as number }) : err(bad);
}

function parseKeyword(json: JsonObject, inner: Fail): Result<Highlight, EngineError> {
  const pill = json.style === 'pill';
  const keys = pill ? ['kind', 'style', 'color', 'shape', 'ms'] : ['kind', 'style'];
  const problem = keyProblem(json, keys, inner);
  if (problem !== undefined) return err(problem);
  if (json.style !== 'colour' && !pill) {
    return err(inner('style', 'must be "colour" or "pill"'));
  }
  if (!pill) return ok({ kind: 'keyword', style: 'colour' });
  const bad = opaqueColorProblem(json, 'color', inner);
  if (bad !== undefined) return err(bad);
  const shaped = pillShape(json, inner);
  if (!shaped.ok) return shaped;
  return ok({ kind: 'keyword', style: 'pill', color: json.color as string, ...shaped.value });
}

function withColor(
  json: JsonObject,
  key: 'color' | 'upcomingColor',
  inner: Fail,
): Result<Highlight, EngineError> {
  const problem = keyProblem(json, ['kind', key], inner);
  const bad = problem ?? opaqueColorProblem(json, key, inner);
  if (bad !== undefined) return err(bad);
  const value = json[key] as string;
  return ok(
    key === 'color' ? { kind: 'box', color: value } : { kind: 'karaoke', upcomingColor: value },
  );
}

export function parseHighlight(
  json: unknown,
  path: string,
  fail: Fail,
): Result<Highlight, EngineError> {
  const inner = nestedFail(fail, path);
  const found = kindOf(json, HIGHLIGHTS, inner);
  if (!found.ok) return found;
  const { json: obj, kind } = found.value;
  if (kind === 'pop') return parsePop(obj, inner);
  if (kind === 'keyword') return parseKeyword(obj, inner);
  if (kind === 'box') return withColor(obj, 'color', inner);
  if (kind === 'karaoke') return withColor(obj, 'upcomingColor', inner);
  if (kind === 'marker') return parseMarker(obj, inner);
  if (kind === 'build') return parseBuild(obj, inner);
  const problem = keyProblem(obj, ['kind'], inner);
  return problem === undefined ? ok({ kind } as Highlight) : err(problem);
}
