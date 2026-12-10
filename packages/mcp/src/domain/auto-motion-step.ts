import { compositeCommand, prepareEdit, type EditCommand, type EditStep } from '@reelsmith/edit';
import { err, ok, type Analysis, type EditPlan, type PlanIssue } from '@reelsmith/schema';
import { autoMotion } from './auto-motion.js';
import type { BeatSnap, BeatTrack } from './auto-motion-beats.js';
import type { MotionIntensity } from './auto-motion-profile.js';
import type { SoundOption } from './auto-motion-sound-pick.js';

export interface AutoMotionFacts {
  readonly analysis: Analysis;
  readonly sounds: readonly SoundOption[];
  readonly tracks: readonly BeatTrack[];
}

const SNAP_NOTE: Readonly<Record<BeatSnap, string>> = {
  'on-beat': "; moves and hits on the music's beats and eighth notes",
  'no-music': '',
  'unclear-beat': "; the music's beat is unclear, so nothing was snapped to it",
};

function describe(
  intensity: MotionIntensity,
  result: { added: { moves: number; sfx: number }; beatSnap: BeatSnap },
): string {
  const { moves, sfx } = result.added;
  return `Auto motion (${intensity}): ${String(moves)} camera move${moves === 1 ? '' : 's'}, ${String(sfx)} sound effect${sfx === 1 ? '' : 's'}${SNAP_NOTE[result.beatSnap]}`;
}

/**
 * auto_motion as a revise step: the camera and sound-effect slices replaced by the pass's
 * result in one undoable command. A slice the pass leaves as it was is not touched.
 */
export function autoMotionStep(intensity: MotionIntensity, facts: AutoMotionFacts): EditStep {
  return (plan: EditPlan) => {
    const result = autoMotion({ plan, intensity, ...facts });
    const description = describe(intensity, result);
    const commands: EditCommand[] = [];
    let current = plan;
    const slices = [
      { key: 'camera', value: result.moves.length === 0 ? undefined : { moves: result.moves } },
      { key: 'sfx', value: result.sfx.length === 0 ? undefined : result.sfx },
    ] as const;
    for (const slice of slices) {
      const prepared = prepareEdit(current, { ...slice, description });
      if (!prepared.ok) {
        if (isNoChange(prepared.error)) continue;
        return prepared;
      }
      const applied = prepared.value.apply(current);
      if (!applied.ok) return applied;
      commands.push(prepared.value);
      current = applied.value;
    }
    if (commands.length === 0) return err([nothingToAdd(intensity)]);
    return ok(compositeCommand(description, commands));
  };
}

function isNoChange(issues: readonly PlanIssue[]): boolean {
  return issues.length === 1 && issues[0]?.code === 'NO_CHANGE';
}

function nothingToAdd(intensity: MotionIntensity): PlanIssue {
  return {
    severity: 'error',
    code: 'NO_CHANGE',
    path: 'camera.moves',
    message: `Auto motion (${intensity}) would leave the plan as it is: its moves are already there, or the user's own moves leave no room.`,
    hint: 'Try another intensity, or remove a camera move first.',
  };
}
