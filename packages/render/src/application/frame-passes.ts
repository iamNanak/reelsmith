import type { FrameRate } from '@reelsmith/schema';
import { captionAt } from '../domain/caption-frame.js';
import type { CaptionLayout } from '../domain/caption-layout.js';
import type { CaptionPage } from '../domain/caption-pages.js';
import { captionPaintFor, type CaptionLook } from '../domain/caption-paint.js';
import { cueAt, type ScheduledCue } from '../domain/cue-schedule.js';
import { frameStartMs } from '../domain/frame-clock.js';
import { hasTransparency } from '../domain/mask-check.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { CueAnimation, LayerPainter } from '../ports/layer-painter.port.js';
import type { RgbaRegion, Surface } from '../ports/surface.port.js';

/** One cue ready to draw. */
export interface PassCue {
  readonly key: string;
  readonly schedule: ScheduledCue;
  readonly animation: CueAnimation;
}

export interface PassInput {
  readonly surface: Surface;
  readonly painter: LayerPainter;
  readonly rate: FrameRate;
  readonly cues: readonly PassCue[];
  /** Pages and their layouts, index for index; empty for no caption pass. */
  readonly captions: {
    readonly pages: readonly CaptionPage[];
    readonly layouts: readonly CaptionLayout[];
  };
  readonly look: CaptionLook;
  /** False skips the masked speaker pass for the whole render. */
  readonly maskReady: boolean;
}

export interface FramePasses {
  /** Draws output frame `index` from its source frame: background → cue → speaker → captions. */
  draw(frame: RgbaFrame, index: number): void;
  /** Frames where a mask was expected but the source frame had none. */
  readonly maskMisses: number;
}

function cuePass(input: PassInput) {
  const groups = new Map<string, PassCue[]>();
  for (const cue of input.cues)
    groups.set(cue.schedule.slot, [...(groups.get(cue.schedule.slot) ?? []), cue]);
  return (atMs: number) => {
    for (const group of groups.values()) {
      const active = cueAt(
        group.map((cue) => cue.schedule),
        atMs,
      );
      const cue = group.find((item) => item.schedule === active?.cue);
      const region = active === undefined ? undefined : cue?.animation.paint(active.frame);
      if (region !== undefined) input.surface.drawLayer(region);
    }
  };
}

function captionPass(input: PassInput) {
  let last: { page: number; unit: unknown; region: RgbaRegion | undefined } | undefined;
  return (atMs: number) => {
    const state = captionAt(input.captions.pages, atMs);
    const layout = state === undefined ? undefined : input.captions.layouts[state.pageIndex];
    if (state === undefined || layout === undefined) return;
    if (last?.page !== state.pageIndex || last.unit !== state.unit) {
      const paint = captionPaintFor(layout, state.unit, input.look);
      last = { page: state.pageIndex, unit: state.unit, region: input.painter.paintCaption(paint) };
    }
    // The same region object again lets the surface reuse its upload (0006 tuned hybrid).
    if (last.region !== undefined) input.surface.drawLayer(last.region);
  };
}

export function createPasses(input: PassInput): FramePasses {
  const drawCues = cuePass(input);
  const drawCaptions = captionPass(input);
  let maskMisses = 0;
  return {
    get maskMisses() {
      return maskMisses;
    },
    draw(frame, index) {
      const atMs = frameStartMs(input.rate, index);
      input.surface.drawFrame(frame);
      drawCues(atMs);
      if (input.maskReady && hasTransparency(frame.data)) input.surface.drawMasked(frame);
      else if (input.maskReady) maskMisses += 1;
      drawCaptions(atMs);
    },
  };
}
