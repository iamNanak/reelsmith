import { err, type EditPlan, type PlanIssue, type Result } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import type { PlanSlices } from '../plan-slices.js';
import { prepareEdit } from '../slice-command.js';
import { formatRange, sortByStart, withoutItem } from './id-items.js';

type CameraInput = NonNullable<PlanSlices['camera']>;
type CameraMoveInput = NonNullable<CameraInput['moves']>[number];
type EditResult = Result<EditCommand, PlanIssue[]>;

/** Adds a punch-in or zoom over a stretch of source time, kept in time order. */
export function addCameraMove(
  plan: EditPlan,
  options: { readonly move: CameraMoveInput },
): EditResult {
  const { move } = options;
  const moves = sortByStart<CameraMoveInput>([...(plan.camera?.moves ?? []), move]);
  return prepareEdit(plan, {
    key: 'camera',
    value: { ...plan.camera, moves },
    description: `Added camera move ${move.id} (${formatRange(move.range)})`,
  });
}

/** Removes a camera move; with no moves left, the camera section is dropped. */
export function removeCameraMove(plan: EditPlan, options: { readonly id: string }): EditResult {
  const list = { items: plan.camera?.moves ?? [], path: 'camera.moves', noun: 'camera move' };
  const moves = withoutItem(list, options.id);
  if (!moves.ok) {
    return err(moves.error);
  }
  return prepareEdit(plan, {
    key: 'camera',
    value: moves.value.length === 0 ? undefined : { ...plan.camera, moves: moves.value },
    description: `Removed camera move ${options.id}`,
  });
}
