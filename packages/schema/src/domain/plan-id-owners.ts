import type { EditPlan } from './edit-plan.js';
import { formatPath } from './issues.js';

export interface IdOwner {
  readonly id: string;
  readonly path: string;
}

function listOwners(key: string, items: readonly { id: string }[] | undefined): IdOwner[] {
  return (items ?? []).map((item, i) => ({ id: item.id, path: formatPath([key, i, 'id']) }));
}

/** Every item in the plan that carries an id, with the path an issue should point at. */
export function idOwners(plan: EditPlan): IdOwner[] {
  const owners = listOwners('cuts', plan.cuts);
  if (plan.audio.music !== undefined) {
    owners.push({ id: plan.audio.music.id, path: 'audio.music.id' });
  }
  owners.push(
    ...listOwners('audio.sfx', plan.audio.sfx),
    ...listOwners('visuals', plan.visuals),
    ...listOwners('broll', plan.broll),
    ...listOwners('stages', plan.stages),
    ...listOwners('camera.moves', plan.camera?.moves),
  );
  return owners;
}
