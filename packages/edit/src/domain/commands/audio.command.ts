import { err, type EditPlan, type PlanIssue, type Result } from '@reelsmith/schema';
import type { EditCommand } from '../edit-command.js';
import type { PlanSlices } from '../plan-slices.js';
import { prepareEdit } from '../slice-command.js';
import { undefinedIfEmpty, withoutItem } from './id-items.js';

type MusicInput = NonNullable<PlanSlices['music']>;
type SfxInput = NonNullable<PlanSlices['sfx']>[number];
type EditResult = Result<EditCommand, PlanIssue[]>;

/** Sets or replaces the background music track. */
export function setMusic(plan: EditPlan, options: { readonly music: MusicInput }): EditResult {
  return prepareEdit(plan, {
    key: 'music',
    value: options.music,
    description: `Set music to ${options.music.trackId}`,
  });
}

export function clearMusic(plan: EditPlan): EditResult {
  return prepareEdit(plan, { key: 'music', value: undefined, description: 'Removed music' });
}

/** Adds a sound effect at a source time (dropped at render if that moment is cut). */
export function addSfx(plan: EditPlan, options: { readonly sfx: SfxInput }): EditResult {
  const { sfx } = options;
  return prepareEdit(plan, {
    key: 'sfx',
    value: [...(plan.audio.sfx ?? []), sfx],
    description: `Added sound effect ${sfx.id} (${sfx.trackId} at ${String(sfx.atMs)} ms)`,
  });
}

/** Removes a sound effect; with none left, the list is dropped. */
export function removeSfx(plan: EditPlan, options: { readonly id: string }): EditResult {
  const list = { items: plan.audio.sfx ?? [], path: 'audio.sfx', noun: 'sound effect' };
  const sfx = withoutItem(list, options.id);
  if (!sfx.ok) {
    return err(sfx.error);
  }
  return prepareEdit(plan, {
    key: 'sfx',
    value: undefinedIfEmpty(sfx.value),
    description: `Removed sound effect ${options.id}`,
  });
}
