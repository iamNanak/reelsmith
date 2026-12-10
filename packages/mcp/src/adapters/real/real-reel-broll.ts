import {
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type Result,
  type Sfx,
} from '@reelsmith/schema';
import type { BrollMediaMap } from '../../ports/broll-probe.port.js';

/** The engine calls B-roll needs before the encoder opens. */
export interface BrollSoundEngine {
  /** Entry sounds of the plan's B-roll as SFX in source time; [] when there is none. */
  brollSounds(plan: EditPlan, analysis: Analysis): Promise<Result<readonly Sfx[], EngineError>>;
  /**
   * Every B-roll file probed again (decision 0014): a file deleted or unreadable since
   * plan_edit is that error (BROLL_FILE_NOT_FOUND, ...); a changed one is probed as it is now.
   */
  probeBroll(plan: EditPlan, signal?: AbortSignal): Promise<Result<BrollMediaMap, EngineError>>;
}

/**
 * The `broll` render draws from, as fields to spread into its request: none for a plan without
 * B-roll (probeBroll is not called and the request is as before B-roll existed).
 */
export async function brollRenderMedia(
  engines: Pick<BrollSoundEngine, 'probeBroll'>,
  req: { readonly plan: EditPlan; readonly signal?: AbortSignal | undefined },
): Promise<Result<{ broll?: BrollMediaMap }, EngineError>> {
  const { plan, signal } = req;
  if ((plan.broll ?? []).length === 0) return ok({});
  const media = await engines.probeBroll(plan, signal);
  return media.ok ? ok({ broll: media.value }) : media;
}

/**
 * The SFX the encoder opens with: the plan's own, then the B-roll entry sounds (decision 0014).
 * The encoder fixes its SFX before render draws, so they are worked out here. A plan without
 * B-roll gets exactly `plan.audio.sfx`, untouched, and brollSounds is not called.
 */
export async function brollEncoderSfx(
  engines: BrollSoundEngine,
  req: { plan: EditPlan; analysis: Analysis },
): Promise<Result<readonly Sfx[] | undefined, EngineError>> {
  const planned = req.plan.audio.sfx;
  if ((req.plan.broll ?? []).length === 0) return ok(planned);
  const sounds = await engines.brollSounds(req.plan, req.analysis);
  if (!sounds.ok) return sounds;
  return ok(sounds.value.length === 0 ? planned : [...(planned ?? []), ...sounds.value]);
}
