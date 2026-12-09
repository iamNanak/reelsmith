import { closestKey, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { CAPTION_LIMITS, type Highlight, type LineRule, type Treatment } from './caption-axes.js';
import { isNumber, keyProblem, type Fail } from './caption-look.js';
import { isObject, type JsonObject } from './lottie-json.js';

/**
 * Reads the three axes of a captions.json preset (lines, treatment, highlight). `fail` already
 * carries the preset's path prefix; `path` is the axis field name. Pure.
 */
const OPAQUE = /^#[0-9a-f]{6}$/i;
const TREATMENTS = ['none', 'soft', 'strong', 'outline', 'box'];
const HIGHLIGHTS = ['none', 'colour', 'box', 'karaoke', 'pop', 'reveal', 'keyword'];

function inRange(value: unknown, range: readonly [number, number]): value is number {
  return isNumber(value) && value >= range[0] && value <= range[1];
}

function opaque(json: JsonObject, key: string, inner: Fail) {
  const value = json[key];
  if (typeof value === 'string' && OPAQUE.test(value)) return undefined;
  return inner(key, 'must be an opaque #RRGGBB colour (no alpha digits)');
}

/** A Fail whose paths all sit under `path` (the axis field); '' means the axis itself. */
function nestedFail(fail: Fail, path: string): Fail {
  return (inner, problem, hint) => fail(inner === '' ? path : `${path}.${inner}`, problem, hint);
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
  if (shape !== 'line' && shape !== 'block') {
    return err(inner('shape', 'must be "line" or "block"'));
  }
  const bad = opaque(json, 'color', inner);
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
  const problem = keyProblem(obj, ['kind'], inner);
  if (problem !== undefined) return err(problem);
  return ok({ kind } as Treatment);
}

function parsePop(json: JsonObject, inner: Fail): Result<Highlight, EngineError> {
  const problem = keyProblem(json, ['kind', 'scale', 'ms'], inner);
  if (problem !== undefined) return err(problem);
  const { scale, ms } = json;
  const [s0, s1] = CAPTION_LIMITS.popScale;
  if (!inRange(scale, CAPTION_LIMITS.popScale)) {
    return err(inner('scale', `must be a number from ${String(s0)} to ${String(s1)}`));
  }
  const [m0, m1] = CAPTION_LIMITS.popMs;
  if (!inRange(ms, CAPTION_LIMITS.popMs)) {
    return err(inner('ms', `must be a number from ${String(m0)} to ${String(m1)} (ms)`));
  }
  return ok({ kind: 'pop', scale, ms });
}

function parseKeyword(json: JsonObject, inner: Fail): Result<Highlight, EngineError> {
  const pill = json.style === 'pill';
  const keys = pill ? ['kind', 'style', 'color'] : ['kind', 'style'];
  const problem = keyProblem(json, keys, inner);
  if (problem !== undefined) return err(problem);
  if (json.style !== 'colour' && !pill) {
    return err(inner('style', 'must be "colour" or "pill"'));
  }
  if (!pill) return ok({ kind: 'keyword', style: 'colour' });
  const bad = opaque(json, 'color', inner);
  return bad === undefined
    ? ok({ kind: 'keyword', style: 'pill', color: json.color as string })
    : err(bad);
}

function withColor(
  json: JsonObject,
  key: 'color' | 'upcomingColor',
  inner: Fail,
): Result<Highlight, EngineError> {
  const problem = keyProblem(json, ['kind', key], inner);
  const bad = problem ?? opaque(json, key, inner);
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
  const problem = keyProblem(obj, ['kind'], inner);
  return problem === undefined ? ok({ kind } as Highlight) : err(problem);
}
