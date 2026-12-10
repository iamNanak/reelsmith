import {
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type Result,
  type Sfx,
} from '@reelsmith/schema';

/** The one engine call B-roll needs before the encoder opens. */
export interface BrollSoundEngine {
  /** Entry sounds of the plan's B-roll as SFX in source time; [] when there is none. */
  brollSounds(plan: EditPlan, analysis: Analysis): Promise<Result<readonly Sfx[], EngineError>>;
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
