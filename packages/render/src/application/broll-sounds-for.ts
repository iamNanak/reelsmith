import type { Analysis, EditPlan, EngineError, Result, Sfx } from '@reelsmith/schema';
import { ok } from '@reelsmith/schema';
import { scheduleBroll } from '../domain/broll-schedule.js';
import { brollEntrySounds } from '../domain/broll-sounds.js';
import type { StyleSource } from '../ports/style-source.port.js';
import { hookEndOf } from './hook-overlaps.js';
import { prepareRender } from './prepare-render.js';

export type BrollSounds = (
  plan: EditPlan,
  analysis: Analysis,
  soundIds?: readonly string[],
) => Promise<Result<Sfx[], EngineError>>;

/**
 * The entry sounds of a plan's B-roll, in the plan's SFX shape. Shares the render's schedule
 * (hook delay included) so the sound lands with the picture. A plan without B-roll gets [].
 */
export function createBrollSounds(deps: { styles: StyleSource }): BrollSounds {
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
    const sounds = brollEntrySounds({
      scheduled,
      timeline,
      ...(soundIds === undefined ? {} : { soundIds }),
    });
    return ok(sounds);
  };
}
