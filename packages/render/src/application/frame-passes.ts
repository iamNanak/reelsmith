import type { CanvasSize, FrameRate, TimeRange } from '@reelsmith/schema';
import { captionBoxFor } from '../domain/caption-box.js';
import type { CaptionHiddenRanges } from '../domain/caption-hidden.js';
import type { CaptionLayout } from '../domain/caption-layout.js';
import type { CaptionPage } from '../domain/caption-pages.js';
import type { CaptionLook } from '../domain/caption-paint.js';
import { frameStartMs } from '../domain/frame-clock.js';
import type { Rect, Size } from '../domain/geometry.js';
import { splitAt, splitBand, type SplitWindow } from '../domain/split-band.js';
import type { ClipFrames } from '../ports/clip-frames.port.js';
import type { DisplayListPainter, ImageSource } from '../ports/display-list-painter.port.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import type { Surface } from '../ports/surface.port.js';
import type { VisualFrameFn } from '../ports/visual-frames.port.js';
import type { CameraRig } from './camera-setup.js';
import { splitWindows, type SplitCandidate } from './split-setup.js';
import { FootagePass, SpeakerPass } from './passes/footage-passes.js';
import type { LayerPass } from './passes/layer-pass.js';
import { CaptionPass, CuePass, type PassCue } from './passes/overlay-passes.js';
import { InFrontPass, VisualPass } from './passes/visual-pass.js';
import { settleFallbacks, type VisualFallback } from './visual-fallbacks.js';
import type { ScheduledVisual } from './visual-setup.js';

export type { PassCue } from './passes/overlay-passes.js';

export interface PassVisuals {
  readonly frames: VisualFrameFn;
  readonly images: ImageSource;
  /** Video B-roll frames (encode's FFmpeg decoders); absent reports clips as missing. */
  readonly clips?: ClipFrames;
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
    /** Output ms where no caption draws (the hook card); absent hides nothing. */
    readonly hiddenRanges?: CaptionHiddenRanges;
  };
  readonly look: CaptionLook;
  /** False skips the masked speaker pass for the whole render. */
  readonly maskReady: boolean;
  /** The composition root's choice for this build (SpeakerPassOptions.skipOverOwnFootage). */
  readonly skipSpeakerOverOwnFootage: boolean;
  /** Moves the footage and the speaker cut-out; absent keeps the frame still. */
  readonly camera?: CameraRig;
  /** Data visuals; absent draws none. */
  readonly visuals?: PassVisuals;
  /** Split-screen windows (split-setup.ts), with the source size their aim is given in. */
  readonly splits?: { readonly candidates: readonly SplitCandidate[]; readonly source: Size };
}

export interface FramePasses {
  /**
   * Draws output frame `index` from its source frame: footage → back cues → visuals behind the
   * speaker → speaker → behind-speaker visuals with no room clear of the speaker → other
   * visuals → front cues (the hook card, decision 0013) → captions. Visuals are laid out clear
   * of the captions; captions go last so neither a full-screen card nor the hook covers them.
   * The camera moves only footage and speaker.
   */
  draw(frame: RgbaFrame, index: number): void;
  /** Decodes the video B-roll frames output frame `index` shows; call it before `draw`. */
  prepare(index: number): Promise<void>;
  /** Frames where a mask was expected but the source frame had none. */
  readonly maskMisses: number;
  /** Display-list image refs that could not be found. */
  readonly missingImages: readonly string[];
  /** Behind-speaker visuals drawn in front, clear of the face: no room behind kept them readable. */
  readonly visualsInFront: readonly string[];
  /** Visuals with no face-clear room, shown as a split (or full-screen) instead. */
  readonly visualFallbacks: readonly VisualFallback[];
  /** Split frames whose top half no visual drew (it stayed black). */
  readonly emptySplitFrames: number;
  /** Output ms the split screens are on (back cues are hidden there; front cues still draw). */
  readonly splitRanges: readonly TimeRange[];
}

function visualPasses(
  input: PassInput,
  captionBox: Rect | undefined,
): { behind: VisualPass; front: VisualPass } | undefined {
  const { visuals } = input;
  if (visuals === undefined || visuals.scheduled.length === 0) return undefined;
  const make = (behind: boolean) =>
    new VisualPass({
      surface: input.surface,
      painter: input.painter,
      frames: visuals.frames,
      images: visuals.images,
      ...(visuals.clips === undefined ? {} : { clips: visuals.clips }),
      size: visuals.size,
      visuals: visuals.scheduled.filter(
        (item) => (item.visual.layout === 'behind-speaker') === behind,
      ),
      ...(captionBox === undefined ? {} : { captionBox }),
      behindSpeaker: behind,
    });
  return { behind: make(true), front: make(false) };
}

/** The pass context for one frame: the split band, else the camera view. */
function contextFor(input: PassInput, windows: readonly SplitWindow[]) {
  const size = { width: input.surface.width, height: input.surface.height };
  return (frame: RgbaFrame, index: number) => {
    const atMs = frameStartMs(input.rate, index);
    const split = splitAt(windows, atMs);
    const marks = { drawnUnderSpeaker: false };
    if (split === undefined || input.splits === undefined) {
      return { index, atMs, view: input.camera?.viewAt(atMs, frame.crop), marks };
    }
    const at = { frame: size, source: input.splits.source };
    const band = splitBand(split, frame.crop === undefined ? at : { ...at, crop: frame.crop });
    return { index, atMs, view: undefined, split: band, marks };
  };
}

/**
 * The passes in paint order: footage, back cues, visuals around the speaker, front cues (the
 * hook card, in front of the speaker and every visual), captions on top.
 */
function passList(
  input: PassInput,
  speaker: SpeakerPass,
  visuals: ReturnType<typeof visualPasses>,
): LayerPass[] {
  const { pages, layouts, hiddenRanges } = input.captions;
  return [
    new FootagePass(input.surface),
    new CuePass(input.surface, input.cues, 'back'),
    ...(visuals === undefined ? [] : [visuals.behind]),
    speaker,
    ...(visuals === undefined ? [] : [new InFrontPass(input.surface, visuals.behind)]),
    ...(visuals === undefined ? [] : [visuals.front]),
    new CuePass(input.surface, input.cues, 'front'),
    new CaptionPass({
      surface: input.surface,
      painter: input.painter,
      pages,
      layouts,
      look: input.look,
      rate: input.rate,
      ...(hiddenRanges === undefined ? {} : { hiddenRanges }),
    }),
  ];
}

/** Visuals with no face-clear room become splits (visual-fallbacks.ts), with their windows. */
function settled(input: PassInput, captionBox: Rect | undefined) {
  const { visuals } = input;
  const candidates = input.splits?.candidates ?? [];
  if (visuals === undefined) return { input, candidates, fallbacks: [] };
  const place = { size: visuals.size, ...(captionBox === undefined ? {} : { captionBox }) };
  const moved = settleFallbacks(visuals.scheduled, visuals.frames, place);
  return {
    input: { ...input, visuals: { ...visuals, scheduled: moved.scheduled } },
    candidates: [...candidates, ...moved.splits],
    fallbacks: moved.fallbacks,
  };
}

/** Decodes every video B-roll frame both visual passes draw at output frame `index`. */
async function loadClips(
  input: PassInput,
  visuals: ReturnType<typeof visualPasses>,
  index: number,
): Promise<void> {
  const clips = input.visuals?.clips;
  if (visuals === undefined || clips === undefined) return;
  const atMs = frameStartMs(input.rate, index);
  const requests = [...visuals.behind.clipRequests(atMs), ...visuals.front.clipRequests(atMs)];
  await clips.load(requests, input.rate);
}

export function createPasses(passInput: PassInput): FramePasses {
  const speaker = new SpeakerPass(passInput.surface, {
    maskReady: passInput.maskReady,
    skipOverOwnFootage: passInput.skipSpeakerOverOwnFootage,
  });
  const captionBox = captionBoxFor(passInput.captions.layouts, passInput.look);
  const { input, candidates, fallbacks } = settled(passInput, captionBox);
  const visuals = visualPasses(input, captionBox);
  const size = { width: input.surface.width, height: input.surface.height };
  const windows = splitWindows(candidates, size, captionBox);
  const context = contextFor(input, windows);
  const passes = passList(input, speaker, visuals);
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
    visualFallbacks: fallbacks,
    splitRanges: windows.map((w) => w.range),
    get emptySplitFrames() {
      return visuals?.front.emptySplitFrames ?? 0;
    },
    draw(frame, index) {
      const ctx = context(frame, index);
      for (const pass of passes) pass.render(frame, ctx);
    },
    prepare: (index) => loadClips(input, visuals, index),
  };
}
