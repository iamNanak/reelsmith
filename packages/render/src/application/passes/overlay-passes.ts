import { captionAt } from '../../domain/caption-frame.js';
import type { CaptionLayout } from '../../domain/caption-layout.js';
import type { CaptionPage } from '../../domain/caption-pages.js';
import { captionPaintFor, type CaptionLook } from '../../domain/caption-paint.js';
import { cueAt, type ScheduledCue } from '../../domain/cue-schedule.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { CueAnimation, LayerPainter } from '../../ports/layer-painter.port.js';
import type { RgbaRegion, Surface } from '../../ports/surface.port.js';
import type { LayerPass, PassContext } from './layer-pass.js';

/** One cue ready to draw. */
export interface PassCue {
  readonly key: string;
  readonly schedule: ScheduledCue;
  readonly animation: CueAnimation;
}

/** Style cues (the Billboard word): at most one per slot group, fixed on the canvas. */
export class CuePass implements LayerPass {
  private readonly groups = new Map<string, PassCue[]>();

  constructor(
    private readonly surface: Surface,
    cues: readonly PassCue[],
  ) {
    for (const cue of cues) {
      const slot = cue.schedule.slot;
      this.groups.set(slot, [...(this.groups.get(slot) ?? []), cue]);
    }
  }

  render(_frame: RgbaFrame, ctx: PassContext): void {
    // The split's visual half covers where cues draw; they are also left out of cueEvents.
    if (ctx.split !== undefined) return;
    for (const group of this.groups.values()) {
      const active = cueAt(
        group.map((cue) => cue.schedule),
        ctx.atMs,
      );
      const cue = group.find((item) => item.schedule === active?.cue);
      const region = active === undefined ? undefined : cue?.animation.paint(active.frame);
      if (region === undefined) continue;
      this.surface.drawLayer(region);
      ctx.marks.drawnUnderSpeaker = true;
    }
  }
}

export interface CaptionPassInput {
  readonly surface: Surface;
  readonly painter: LayerPainter;
  /** Pages and their layouts, index for index. */
  readonly pages: readonly CaptionPage[];
  readonly layouts: readonly CaptionLayout[];
  readonly look: CaptionLook;
}

/** Word-by-word captions, fixed on the canvas; repainted only when the lit word changes. */
export class CaptionPass implements LayerPass {
  private last: { page: number; unit: unknown; region: RgbaRegion | undefined } | undefined;

  constructor(private readonly input: CaptionPassInput) {}

  render(_frame: RgbaFrame, ctx: PassContext): void {
    const { input } = this;
    const state = captionAt(input.pages, ctx.atMs);
    const layout = state === undefined ? undefined : input.layouts[state.pageIndex];
    if (state === undefined || layout === undefined) return;
    if (this.last?.page !== state.pageIndex || this.last.unit !== state.unit) {
      const paint = captionPaintFor(layout, state.unit, input.look);
      const region = input.painter.paintCaption(paint);
      this.last = { page: state.pageIndex, unit: state.unit, region };
    }
    // The same region object again lets the surface reuse its upload (0006 tuned hybrid).
    if (this.last.region !== undefined) input.surface.drawLayer(this.last.region);
  }
}
