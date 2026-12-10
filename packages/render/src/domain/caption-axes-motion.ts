import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { motionTiming } from '@reelsmith/viz';
import { CAPTION_LIMITS, type Highlight, type Treatment } from './caption-axes.js';
import { isNumber, keyProblem, opaqueColorProblem, type Fail } from './caption-look.js';
import type { JsonObject } from './lottie-json.js';

/** Parses the axis kinds with their own timing or size: glow, marker and build. */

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

/** A build without `ms` enters on the shared motion table's caption-word length. */
function buildProblem(json: JsonObject, inner: Fail): EngineError | undefined {
  const { buildMs, buildRisePx, buildBlurPx } = CAPTION_LIMITS;
  return (
    keyProblem(json, ['kind', 'ms', 'risePx', 'blurPx'], inner) ??
    (json.ms === undefined
      ? undefined
      : rangeProblem(json, 'ms', { range: buildMs, unit: 'ms', fail: inner })) ??
    rangeProblem(json, 'risePx', { range: buildRisePx, unit: 'px', fail: inner }) ??
    (json.blurPx === undefined
      ? undefined
      : rangeProblem(json, 'blurPx', { range: buildBlurPx, unit: 'px', fail: inner }))
  );
}

export function parseBuild(json: JsonObject, inner: Fail): Result<Highlight, EngineError> {
  const problem = buildProblem(json, inner);
  if (problem !== undefined) return err(problem);
  const ms = (json.ms as number | undefined) ?? motionTiming('caption-word').inMs;
  const build = { kind: 'build' as const, ms, risePx: json.risePx as number };
  return ok(json.blurPx === undefined ? build : { ...build, blurPx: json.blurPx as number });
}
