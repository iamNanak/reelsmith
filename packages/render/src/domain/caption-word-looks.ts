import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { CAPTION_LIMITS, type Gradient, type Wobble } from './caption-axes.js';
import { rangeProblem } from './caption-axes-motion.js';
import { isObject, type JsonObject } from './lottie-json.js';
import { keyProblem, nested, opaqueColorProblem, type Fail } from './caption-look.js';

/**
 * A preset's per-word extras: `wobble` (a fixed tilt and nudge per word), `emphasisGradient`
 * (emphasis words filled with a gradient) and `emphasisScale` (emphasis words drawn bigger).
 * All optional; absent means none. Pure.
 */
export interface WordLooks {
  readonly wobble?: Wobble;
  readonly emphasisGradient?: Gradient;
  readonly emphasisScale?: number;
}

function parseWobble(json: unknown, fail: Fail): Result<Wobble, EngineError> {
  if (!isObject(json)) return err(fail('wobble', 'must be an object { deg, px }'));
  const inner = nested(fail, 'wobble.');
  const problem =
    keyProblem(json, ['deg', 'px'], inner) ??
    rangeProblem(json, 'deg', { range: CAPTION_LIMITS.wobbleDeg, unit: 'degrees', fail: inner }) ??
    rangeProblem(json, 'px', { range: CAPTION_LIMITS.wobblePx, unit: 'px', fail: inner });
  return problem === undefined
    ? ok({ deg: json.deg as number, px: json.px as number })
    : err(problem);
}

function parseGradient(json: unknown, fail: Fail): Result<Gradient, EngineError> {
  if (!isObject(json)) return err(fail('emphasisGradient', 'must be an object { from, to }'));
  const inner = nested(fail, 'emphasisGradient.');
  const problem =
    keyProblem(json, ['from', 'to'], inner) ??
    opaqueColorProblem(json, 'from', inner) ??
    opaqueColorProblem(json, 'to', inner);
  return problem === undefined
    ? ok({ from: json.from as string, to: json.to as string })
    : err(problem);
}

export function parseWordLooks(json: JsonObject, fail: Fail): Result<WordLooks, EngineError> {
  const { wobble, emphasisGradient } = json;
  const looks: { -readonly [K in keyof WordLooks]: WordLooks[K] } = {};
  if (wobble !== undefined) {
    const parsed = parseWobble(wobble, fail);
    if (!parsed.ok) return parsed;
    looks.wobble = parsed.value;
  }
  if (emphasisGradient !== undefined) {
    const parsed = parseGradient(emphasisGradient, fail);
    if (!parsed.ok) return parsed;
    looks.emphasisGradient = parsed.value;
  }
  if ('emphasisScale' in json) {
    const range = { range: CAPTION_LIMITS.emphasisScale, unit: 'times', fail };
    const problem = rangeProblem(json, 'emphasisScale', range);
    if (problem !== undefined) return err(problem);
    looks.emphasisScale = json.emphasisScale as number;
  }
  return ok(looks);
}
