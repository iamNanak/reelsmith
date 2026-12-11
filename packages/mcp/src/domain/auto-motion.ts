import {
  buildTimeline,
  parseEditPlan,
  type Analysis,
  type CameraMove,
  type EditPlan,
  type Sfx,
} from '@reelsmith/schema';
import { beatGrid, type BeatSnap, type BeatTrack } from './auto-motion-beats.js';
import { accentMoves, baseMoves } from './auto-motion-camera.js';
import { autoSfx } from './auto-motion-sfx.js';
import type { SoundOption } from './auto-motion-sound-pick.js';
import {
  MOTION_PROFILES,
  type MotionContext,
  type MotionIntensity,
} from './auto-motion-profile.js';

/**
 * The auto-motion pass: camera moves and sound effects filled in from the analysis, so a
 * talking head never sits still for long. Pure and deterministic. Items it adds get ids that
 * start with `auto-`; a re-run replaces only those, never what the user or agent placed.
 */
const AUTO_ID_PREFIX = 'auto-';

export interface AutoMotionInput {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly intensity: MotionIntensity;
  /** Sound effects the plan can name (list_assets), with their categories. */
  readonly sounds: readonly SoundOption[];
  /** Catalogue music, so accents can land on the plan's music beats. */
  readonly tracks?: readonly BeatTrack[];
}

/** The plan's whole camera and sound-effect lists after the pass, plus what it added. */
export interface AutoMotion {
  readonly moves: CameraMove[];
  readonly sfx: Sfx[];
  readonly added: { readonly moves: number; readonly sfx: number };
  /** Whether accents were put on the music's beats, and if not, why. */
  readonly beatSnap: BeatSnap;
}

export const isAutoId = (id: string): boolean => id.startsWith(AUTO_ID_PREFIX);

/** The plan with every item an earlier pass added taken out. */
function withoutAutoMotion(plan: EditPlan): EditPlan {
  const moves = (plan.camera?.moves ?? []).filter((move) => !isAutoId(move.id));
  const sfx = (plan.audio.sfx ?? []).filter((sound) => !isAutoId(sound.id));
  return { ...plan, camera: { moves }, audio: { ...plan.audio, sfx } };
}

export function autoMotion(input: AutoMotionInput): AutoMotion {
  const plan = withoutAutoMotion(input.plan);
  const timeline = buildTimeline(plan, input.analysis);
  const ctx: MotionContext = {
    plan,
    analysis: input.analysis,
    timeline,
    profile: MOTION_PROFILES[input.intensity],
    grid: beatGrid(plan, timeline, input.tracks ?? []),
  };
  const bases = baseMoves(ctx);
  const added = numbered('cam', bySource([...bases, ...accentMoves(ctx, bases)], startOf));
  const moves = bySource([...(plan.camera?.moves ?? []), ...added], startOf);
  const sounds = numbered('sfx', autoSfx(ctx, input.sounds, moves));
  return {
    moves,
    sfx: bySource([...(plan.audio.sfx ?? []), ...sounds], (s) => s.atMs),
    added: { moves: added.length, sfx: sounds.length },
    beatSnap: ctx.grid.snap,
  };
}

function numbered<T extends { readonly id: string }>(kind: string, items: readonly T[]): T[] {
  return items.map((item, n) => ({ ...item, id: `${AUTO_ID_PREFIX}${kind}-${String(n + 1)}` }));
}

const startOf = (move: CameraMove): number => move.range.startMs;

function bySource<T>(items: readonly T[], at: (item: T) => number): T[] {
  return [...items].sort((a, b) => at(a) - at(b));
}

/** The plan with the pass applied, parsed; for tests and callers that skip the edit history. */
export function applyAutoMotion(input: AutoMotionInput): EditPlan {
  const result = autoMotion(input);
  const parsed = parseEditPlan({
    ...input.plan,
    camera: { moves: result.moves },
    audio: { ...input.plan.audio, sfx: result.sfx },
  });
  if (!parsed.ok)
    throw new Error(`auto motion made an invalid plan: ${parsed.error[0]?.message ?? ''}`);
  return parsed.value;
}
