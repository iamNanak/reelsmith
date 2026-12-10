import {
  gradeRangeTimes,
  ok,
  type EngineError,
  type FrameRate,
  type Grade,
  type Result,
  type Sfx,
  type Timeline,
} from '@reelsmith/schema';
import type { AssetErrorCode } from '../domain/asset-index.js';
import type { FrameSpanPlan } from '../domain/frame-spans.js';
import { isVisibleGrade, type LutGrade } from '../domain/grade-chain.js';
import { lutRangeOf, type LutRange, type RangeGrid } from '../domain/grade-ranges.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import { placeSounds, type PlacedSound, type ResolvedSound } from '../domain/sfx-chain.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';

/** A sound effect that was left out; the reel is still made. */
export interface AudioWarning {
  readonly code: AssetErrorCode | 'SFX_CUT';
  readonly message: string;
}

/** Where the grade ranges land: the reel's timeline and frame grid. */
export interface GradePlacement extends RangeGrid {
  readonly timeline: Timeline;
}

function resolveRanges(
  assets: AssetLibrary,
  grade: Grade,
  placement: GradePlacement,
): Result<LutRange[], EngineError> {
  const ranges: LutRange[] = [];
  for (const time of gradeRangeTimes(grade, placement.timeline)) {
    const lutPath = assets.lutPath(time.range.lutId);
    if (!lutPath.ok) return lutPath;
    const range = lutRangeOf(time, lutPath.value, placement);
    if (range !== undefined) ranges.push(range);
  }
  return ok(ranges);
}

/**
 * The plan's grade with its LUT files found. An unknown or missing LUT is an error (the plan
 * asked for a look we cannot give); strength 0 with no ranges checks the id but adds no
 * filters.
 */
export function resolveGrade(
  assets: AssetLibrary,
  grade: Grade | undefined,
  placement: GradePlacement,
): Result<LutGrade | undefined, EngineError> {
  if (grade === undefined) return ok(undefined);
  const lutPath = assets.lutPath(grade.lutId);
  if (!lutPath.ok) return lutPath;
  const ranges = resolveRanges(assets, grade, placement);
  if (!ranges.ok) return ranges;
  const resolved: LutGrade = {
    lutPath: lutPath.value,
    strength: grade.strength,
    ...(ranges.value.length === 0 ? {} : { ranges: ranges.value }),
  };
  return ok(isVisibleGrade(resolved) ? resolved : undefined);
}

export interface SoundRequest {
  readonly sfx?: readonly Sfx[] | undefined;
  readonly timeline: Timeline;
  readonly plan: FrameSpanPlan;
  readonly rate: FrameRate;
}

function resolveSounds(assets: AssetLibrary, sfx: readonly Sfx[]) {
  const resolved: ResolvedSound[] = [];
  const warnings: AudioWarning[] = [];
  for (const sound of sfx) {
    const found = assets.sound(sound.trackId);
    if (!found.ok) {
      const message = `Sound "${sound.id}" was left out: ${found.error.message}`;
      warnings.push({ code: found.error.code, message });
      continue;
    }
    const { path, category, mixPeakDb, activeLufs } = found.value;
    const level =
      mixPeakDb === undefined || activeLufs === undefined
        ? {}
        : { level: { category: category ?? '', mixPeakDb, activeLufs } };
    resolved.push({ id: sound.id, path, atMs: sound.atMs, gainDb: sound.gainDb, ...level });
  }
  return { resolved, warnings };
}

/**
 * The plan's sound effects, found by trackId and placed on the output. Never fails: an
 * unknown or missing sound, or one inside a cut, is left out with a warning.
 */
export function prepareSounds(
  assets: AssetLibrary,
  req: SoundRequest,
): { readonly sounds: readonly PlacedSound[]; readonly warnings: readonly AudioWarning[] } {
  const { resolved, warnings } = resolveSounds(assets, req.sfx ?? []);
  const placement = placeSounds({
    sounds: resolved,
    timeline: req.timeline,
    plan: req.plan,
    grid: { rate: req.rate, sampleRate: SAMPLE_RATE },
  });
  const cut = placement.cut.map((id): AudioWarning => ({
    code: 'SFX_CUT',
    message: `Sound "${id}" starts inside a cut, so it was left out.`,
  }));
  return { sounds: placement.placed, warnings: [...warnings, ...cut] };
}
