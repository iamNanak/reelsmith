import { closestKey, type EditPlan, type PlanIssue } from '@reelsmith/schema';

/** `broll[].sound` that turns the entry sound off. */
const NO_SOUND = 'none';

/**
 * B-roll entry sounds the sound library does not have (decision 0014). Unlike a plan SFX
 * (`audio.sfx`, SFX_NOT_FOUND error), this is a warning: render falls back to the style
 * transition's own sound. Pure.
 */
export function brollSoundIssues(plan: EditPlan, sfxIds: readonly string[]): PlanIssue[] {
  return (plan.broll ?? []).flatMap((item, i): PlanIssue[] => {
    const { sound } = item;
    if (sound === undefined || sound === NO_SOUND || sfxIds.includes(sound)) return [];
    const guess = closestKey(sound, sfxIds);
    return [
      {
        severity: 'warning',
        code: 'SFX_UNKNOWN',
        path: `broll[${String(i)}].sound`,
        message: `B-roll "${item.id}" names the sound "${sound}", which is not a sound effect here, so the style's sound is used.`,
        hint:
          guess === undefined
            ? `Use one of: ${sfxIds.join(', ')}, or "${NO_SOUND}".`
            : `Did you mean "${guess}"?`,
      },
    ];
  });
}
