import type { CanvasSize, FrameRate, TimeRange } from '@reelsmith/schema';
import { captionBoxFor } from '../domain/caption-box.js';
import { captionPaintFor } from '../domain/caption-paint.js';
import type { CaptionHiddenRanges } from '../domain/caption-hidden.js';
import type { CaptionLayout } from '../domain/caption-layout.js';
import type { CaptionPage } from '../domain/caption-pages.js';
import type { CaptionLook } from '../domain/caption-paint.js';
import { frameStartMs } from '../domain/frame-clock.js';
import type { Rect, Size } from '../domain/geometry.js';
import { splitAt, splitBand, type SplitWindow } from '../domain/split-band.js';
import type { DisplayListPainter, ImageSource } from '../ports/display-list-painter.port.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import type { Surface } from '../ports/surface.port.js';
import type { VisualFrameFn } from '../ports/visual-frames.port.js';
import type { CameraRig } from './camera-setup.js';
import { splitWindows, type SplitCandidate } from './split-setup.js';
import type { TransitionRig } from './transition-setup.js';
import type { ScheduledEmoji } from './emoji-setup.js';
import { EmojiPass } from './passes/emoji-pass.js';
import type { EmojiFrameFn } from '../ports/emoji-frames.port.js';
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
  /** Cut transitions (transition-setup.ts); absent keeps every cut plain. */
  readonly transitions?: TransitionRig;
  /** Emoji pops (emoji-setup.ts); absent draws none. */
  readonly emojis?: PassEmojis;
}

export interface PassEmojis {
  readonly frames: EmojiFrameFn;
  readonly images: ImageSource;
  readonly scheduled: readonly ScheduledEmoji[];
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
  /** Words whose emoji pop found no spot clear of the face, so it was not drawn. */
  readonly emojiNoRoom: readonly number[];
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
  extras: { visuals: ReturnType<typeof visualPasses>; emojis: EmojiPass | undefined },
): LayerPass[] {
  const { visuals, emojis } = extras;
  const { pages, layouts, hiddenRanges } = input.captions;
  return [
    new FootagePass(input.surface),
    new CuePass(input.surface, input.cues, 'back'),
    ...(visuals === undefined ? [] : [visuals.behind]),
    speaker,
    ...(visuals === undefined ? [] : [new InFrontPass(input.surface, visuals.behind)]),
    ...(visuals === undefined ? [] : [visuals.front]),
    new CuePass(input.surface, input.cues, 'front'),
    ...(emojis === undefined ? [] : [emojis]),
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

/** Each pop sits by the caption page on screen when it pops, else by the whole caption band. */
function besidePages(input: PassInput, scheduled: readonly ScheduledEmoji[]): ScheduledEmoji[] {
  const { pages, layouts } = input.captions;
  return scheduled.map((item) => {
    const at = pages.findIndex((p) => p.startMs <= item.pop.atMs && item.pop.atMs < p.endMs);
    const layout = layouts[at];
    if (layout === undefined) return item;
    return { ...item, captionBox: captionPaintFor(layout, undefined, input.look).box };
  });
}

function emojiPass(input: PassInput, captionBox: Rect | undefined): EmojiPass | undefined {
  const { emojis } = input;
  if (emojis === undefined || emojis.scheduled.length === 0) return undefined;
  return new EmojiPass({
    surface: input.surface,
    painter: input.painter,
    frames: emojis.frames,
    images: emojis.images,
    size: { width: input.surface.width, height: input.surface.height },
    emojis: besidePages(input, emojis.scheduled),
    ...(captionBox === undefined ? {} : { captionBox }),
  });
}

function missingImagesOf(
  visuals: ReturnType<typeof visualPasses>,
  emojis: EmojiPass | undefined,
): string[] {
  const visual =
    visuals === undefined ? [] : [...visuals.behind.missingImages, ...visuals.front.missingImages];
  return [...new Set([...visual, ...(emojis?.missingImages ?? [])])].sort();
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
  const emojis = emojiPass(input, captionBox);
  const passes = passList(input, speaker, { visuals, emojis });
  return {
    get emojiNoRoom() {
      return emojis?.noRoom ?? [];
    },
    get maskMisses() {
      return speaker.maskMisses;
    },
    get missingImages() {
      return missingImagesOf(visuals, emojis);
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
      const plain = context(frame, index);
      const shown = input.transitions?.apply(frame, plain) ?? { frame, ctx: plain };
      for (const pass of passes) pass.render(shown.frame, shown.ctx);
    },
  };
}
