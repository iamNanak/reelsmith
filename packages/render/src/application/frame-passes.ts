import type { CanvasSize, FrameRate } from '@reelsmith/schema';
import { captionBoxFor } from '../domain/caption-box.js';
import type { CaptionLayout } from '../domain/caption-layout.js';
import type { CaptionPage } from '../domain/caption-pages.js';
import type { CaptionLook } from '../domain/caption-paint.js';
import { frameStartMs } from '../domain/frame-clock.js';
import type { DisplayListPainter, ImageSource } from '../ports/display-list-painter.port.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import type { Surface } from '../ports/surface.port.js';
import type { VisualFrameFn } from '../ports/visual-frames.port.js';
import type { CameraRig } from './camera-setup.js';
import { FootagePass, SpeakerPass } from './passes/footage-passes.js';
import type { LayerPass } from './passes/layer-pass.js';
import { CaptionPass, CuePass, type PassCue } from './passes/overlay-passes.js';
import { InFrontPass, VisualPass } from './passes/visual-pass.js';
import type { ScheduledVisual } from './visual-setup.js';

export type { PassCue } from './passes/overlay-passes.js';

export interface PassVisuals {
  readonly frames: VisualFrameFn;
  readonly images: ImageSource;
  readonly size: CanvasSize;
  readonly scheduled: readonly ScheduledVisual[];
}

export interface PassInput {
  readonly surface: Surface;
  readonly painter: LayerPainter & DisplayListPainter;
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
  /** Moves the footage and the speaker cut-out; absent keeps the frame still. */
  readonly camera?: CameraRig;
  /** Data visuals; absent draws none. */
  readonly visuals?: PassVisuals;
}

export interface FramePasses {
  /**
   * Draws output frame `index` from its source frame: footage → cue → visuals behind the
   * speaker → speaker → behind-speaker visuals with no room clear of the speaker → other
   * visuals → captions. Visuals are laid out clear of the captions;
   * captions go last so a full-screen card never covers them. The camera moves only footage
   * and speaker.
   */
  draw(frame: RgbaFrame, index: number): void;
  /** Frames where a mask was expected but the source frame had none. */
  readonly maskMisses: number;
  /** Display-list image refs that could not be found. */
  readonly missingImages: readonly string[];
  /** Behind-speaker visuals drawn in front: no room clear of the speaker kept them readable. */
  readonly visualsInFront: readonly string[];
}

function visualPasses(input: PassInput): { behind: VisualPass; front: VisualPass } | undefined {
  const { visuals } = input;
  if (visuals === undefined || visuals.scheduled.length === 0) return undefined;
  const captionBox = captionBoxFor(input.captions.layouts, input.look);
  const make = (behind: boolean) =>
    new VisualPass({
      surface: input.surface,
      painter: input.painter,
      frames: visuals.frames,
      images: visuals.images,
      size: visuals.size,
      visuals: visuals.scheduled.filter(
        (item) => (item.visual.layout === 'behind-speaker') === behind,
      ),
      ...(captionBox === undefined ? {} : { captionBox }),
      behindSpeaker: behind,
    });
  return { behind: make(true), front: make(false) };
}

export function createPasses(input: PassInput): FramePasses {
  const speaker = new SpeakerPass(input.surface, input.maskReady);
  const visuals = visualPasses(input);
  const { pages, layouts } = input.captions;
  const passes: LayerPass[] = [
    new FootagePass(input.surface),
    new CuePass(input.surface, input.cues),
    ...(visuals === undefined ? [] : [visuals.behind]),
    speaker,
    ...(visuals === undefined ? [] : [new InFrontPass(input.surface, visuals.behind)]),
    ...(visuals === undefined ? [] : [visuals.front]),
    new CaptionPass({
      surface: input.surface,
      painter: input.painter,
      pages,
      layouts,
      look: input.look,
    }),
  ];
  return {
    get maskMisses() {
      return speaker.maskMisses;
    },
    get missingImages() {
      if (visuals === undefined) return [];
      return [...new Set([...visuals.behind.missingImages, ...visuals.front.missingImages])].sort();
    },
    get visualsInFront() {
      return visuals?.behind.inFront ?? [];
    },
    draw(frame, index) {
      const atMs = frameStartMs(input.rate, index);
      const ctx = { index, atMs, view: input.camera?.viewAt(atMs, frame.crop) };
      for (const pass of passes) pass.render(frame, ctx);
    },
  };
}
