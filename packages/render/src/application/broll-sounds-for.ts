import type { Analysis, EditPlan, EngineError, Result, Sfx } from '@reelsmith/schema';
import { ok } from '@reelsmith/schema';
import { scheduleBroll } from '../domain/broll-schedule.js';
import { brollEntrySoundsIndexed, type IndexedSound } from '../domain/broll-sounds.js';
import type { StyleSource } from '../ports/style-source.port.js';
import { hookEndOf } from './hook-overlaps.js';
import { prepareRender } from './prepare-render.js';

export type BrollSounds = (
  plan: EditPlan,
  analysis: Analysis,
  soundIds?: readonly string[],
) => Promise<Result<Sfx[], EngineError>>;

export type IndexedBrollSounds = (
  plan: EditPlan,
  analysis: Analysis,
  soundIds?: readonly string[],
) => Promise<Result<IndexedSound[], EngineError>>;

/**
 * The entry sounds of a plan's B-roll with the item each belongs to. Shares the render's
 * schedule (hook delay included) so the sound lands with the picture. A plan without B-roll
 * gets []. Sound ids never clash with the plan's own SFX ids.
 */
export function createIndexedBrollSounds(deps: { styles: StyleSource }): IndexedBrollSounds {
  return async (plan, analysis, soundIds) => {
    const items = plan.broll ?? [];
    if (items.length === 0) return ok([]);
    const style = await deps.styles.readStyle(plan.style.id);
    if (!style.ok) return style;
    const prepared = prepareRender(plan, analysis, style.value);
    if (!prepared.ok) return prepared;
    const { timeline, brollStyle, cues } = prepared.value;
    const { scheduled } = scheduleBroll({
      items,
      timeline,
      hookEndMs: hookEndOf(cues),
      style: brollStyle,
    });
    return ok(
      brollEntrySoundsIndexed({
        scheduled,
        timeline,
        takenIds: (plan.audio.sfx ?? []).map((sfx) => sfx.id),
        ...(soundIds === undefined ? {} : { soundIds }),
      }),
    );
  };
}

/** Just the SFX, for the encoder. */
export function createBrollSounds(deps: { styles: StyleSource }): BrollSounds {
  const indexed = createIndexedBrollSounds(deps);
  return async (plan, analysis, soundIds) => {
    const found = await indexed(plan, analysis, soundIds);
    return found.ok ? ok(found.value.map((sound) => sound.sfx)) : found;
  };
}
