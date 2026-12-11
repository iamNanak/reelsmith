import type { RgbaFrame } from '../ports/frame.port.js';
import type { BlurLook } from '../ports/surface.port.js';
import type { PassContext } from './passes/layer-pass.js';
import type { StageBackdrops } from './stage-backdrops.js';
import { stageAt, type ScheduledStage } from './stage-setup.js';

export interface PassStages {
  readonly scheduled: readonly ScheduledStage[];
  readonly backdrops: StageBackdrops;
  readonly look: BlurLook;
}

type ContextFn = (frame: RgbaFrame, index: number) => PassContext;

/** The stage on screen joins the context; without stages (or a mask) it is exactly as before. */
export function withStage(
  input: { readonly stages?: PassStages; readonly maskReady: boolean },
  base: ContextFn,
): ContextFn {
  const { stages } = input;
  if (stages === undefined || stages.scheduled.length === 0 || !input.maskReady) return base;
  return (frame, index) => {
    const ctx = base(frame, index);
    const on = stageAt(stages.scheduled, ctx.atMs);
    if (on === undefined) return ctx;
    const blur = on.backdrop !== 'white';
    const backdrop = blur ? stages.backdrops.get(on.id) : undefined;
    const head = on.headTopY === undefined ? {} : { headTopY: on.headTopY };
    const stage = { view: on.view, blur, backdrop, look: stages.look, ...head };
    return { ...ctx, stage };
  };
}
