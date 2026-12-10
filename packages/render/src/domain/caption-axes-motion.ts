import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { CAPTION_LIMITS, type Highlight, type Treatment } from './caption-axes.js';
import { isNumber, keyProblem, opaqueColorProblem, type Fail } from './caption-look.js';
import type { JsonObject } from './lottie-json.js';

/**
 * Reads the treatment and highlight kinds that carry a timing or a size of their own: the `glow`
 * treatment and the `marker` and `build` highlights. `inner` already names the axis. Pure.
 */

export function inRange(value: unknown, range: readonly [number, number]): value is number {
  return isNumber(value) && value >= range[0] && value <= range[1];
}

export function rangeProblem(
  json: JsonObject,
  key: string,
  spec: { readonly range: readonly [number, number]; readonly unit: string; readonly fail: Fail },
): EngineError | undefined {
  if (inRange(json[key], spec.range)) return undefined;
  const [lo, hi] = spec.range;
  return spec.fail(key, `must be a number from ${String(lo)} to ${String(hi)} (${spec.unit})`);
}

export function parseGlow(json: JsonObject, inner: Fail): Result<Treatment, EngineError> {
  const problem =
    keyProblem(json, ['kind', 'color', 'blurPx'], inner) ??
    opaqueColorProblem(json, 'color', inner) ??
    rangeProblem(json, 'blurPx', { range: CAPTION_LIMITS.glowBlurPx, unit: 'px', fail: inner });
  if (problem !== undefined) return err(problem);
  return ok({ kind: 'glow', color: json.color as string, blurPx: json.blurPx as number });
}

export function parseMarker(json: JsonObject, inner: Fail): Result<Highlight, EngineError> {
  const problem =
    keyProblem(json, ['kind', 'color', 'ms'], inner) ??
    opaqueColorProblem(json, 'color', inner) ??
    rangeProblem(json, 'ms', { range: CAPTION_LIMITS.markerMs, unit: 'ms', fail: inner });
  if (problem !== undefined) return err(problem);
  return ok({ kind: 'marker', color: json.color as string, ms: json.ms as number });
}

export function parseBuild(json: JsonObject, inner: Fail): Result<Highlight, EngineError> {
  const problem =
    keyProblem(json, ['kind', 'ms', 'risePx'], inner) ??
    rangeProblem(json, 'ms', { range: CAPTION_LIMITS.buildMs, unit: 'ms', fail: inner }) ??
    rangeProblem(json, 'risePx', { range: CAPTION_LIMITS.buildRisePx, unit: 'px', fail: inner });
  if (problem !== undefined) return err(problem);
  return ok({ kind: 'build', ms: json.ms as number, risePx: json.risePx as number });
}
