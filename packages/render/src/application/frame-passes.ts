import {
  ok,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Result,
  type TimeRange,
} from '@reelsmith/schema';
import { captionBoxFor } from '../domain/caption-box.js';
import { captionPaintFor } from '../domain/caption-paint.js';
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
import type { PlacedBroll } from './broll-place.js';
import type { CameraRig } from './camera-setup.js';
import { splitWindows, type SplitCandidate } from './split-setup.js';
import {
  BrollPass,
  brollContextFor,
  brollCoverRanges,
  type BrollArtLookup,
} from './passes/broll-pass.js';
import type { TransitionRig } from './transition-setup.js';
import type { ScheduledEmoji } from './emoji-setup.js';
import { EmojiPass } from './passes/emoji-pass.js';
import type { EmojiFrameFn } from '../ports/emoji-frames.port.js';
import { FootagePass, SpeakerPass } from './passes/footage-passes.js';
import type { LayerPass, PassContext } from './passes/layer-pass.js';
import { CaptionPass, CuePass, type PassCue } from './passes/overlay-passes.js';
import { InFrontPass, VisualPass } from './passes/visual-pass.js';
import { settleFallbacks, type VisualFallback } from './visual-fallbacks.js';
import type { ScheduledVisual } from './visual-setup.js';
import { withStage, type PassStages } from './stage-context.js';

export type { PassCue } from './passes/overlay-passes.js';
export type { PassStages } from './stage-context.js';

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
    /** Output ms where a wide picture stands on white: captions go on a dark pill. */
    readonly whiteRanges?: readonly { readonly startMs: number; readonly endMs: number }[];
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
  /**
   * B-roll pictures laid out on this canvas and their decoded art (decision 0014); absent draws
   * none and leaves every frame exactly as before.
   */
  readonly broll?: {
    readonly placed: readonly PlacedBroll[];
    readonly art: BrollArtLookup;
    /** Decodes and lets go of pictures before each frame (BrollArtStore.prepare). */
    readonly prepare?: (atMs: number) => Promise<Result<true, EngineError>>;
  };
  /** Cut transitions (transition-setup.ts); absent keeps every cut plain. */
  readonly transitions?: TransitionRig;
  /** Emoji pops (emoji-setup.ts); absent draws none. */
  readonly emojis?: PassEmojis;
  /** Stages (stage-setup.ts), drawn only when the person mask is ready; absent draws none. */
  readonly stages?: PassStages;
}

export interface PassEmojis {
  readonly frames: EmojiFrameFn;
  readonly images: ImageSource;
  readonly scheduled: readonly ScheduledEmoji[];
}

export interface FramePasses {
  /**
   * Draws output frame `index` from its source frame: footage → back cues → visuals behind the
   * speaker → cutout B-roll → speaker → behind-speaker visuals with no room clear of the
   * speaker → other visuals → other B-roll (0014) → front cues (the hook card, decision 0013)
   * → captions. Visuals are laid out clear
   * of the captions; captions go last so neither a full-screen card nor the hook covers them.
   * The camera moves only footage and speaker.
   */
  draw(frame: RgbaFrame, index: number): void;
  /**
   * B-roll only (the plan's list and video visuals): awaited before draw(frame, index), in frame
   * order; its error stops the render. Absent without B-roll, so such a render runs as before.
   */
  readonly beforeDraw?: (index: number) => Promise<Result<true, EngineError>>;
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
  /** Output ms covering B-roll (full, fit, split, cutout) is on; back cues are hidden there. */
  readonly brollCoverRanges: readonly TimeRange[];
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

/** The pass context for one frame: the split band, else the camera view; B-roll when set. */
function contextFor(input: PassInput, windows: readonly SplitWindow[]) {
  const size = { width: input.surface.width, height: input.surface.height };
  const { broll } = input;
  const base = (frame: RgbaFrame, index: number): PassContext => {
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
  const staged = withStage(input, base);
  // Without B-roll the context is exactly as before (no `broll` key at all).
  if (broll === undefined) return staged;
  const brollAt = brollContextFor(broll.placed);
  return (frame: RgbaFrame, index: number): PassContext => {
    const ctx = staged(frame, index);
    return { ...ctx, broll: brollAt(ctx.atMs) };
  };
}

/** The two B-roll passes, only when the render has B-roll. */
function brollPasses(input: PassInput): { behind: LayerPass[]; front: LayerPass[] } {
  const { broll } = input;
  if (broll === undefined) return { behind: [], front: [] };
  const make = (layer: 'behind' | 'front') =>
    new BrollPass({ surface: input.surface, placed: broll.placed, art: broll.art, layer });
  return { behind: [make('behind')], front: [make('front')] };
}

/**
 * The passes in paint order: footage, back cues, visuals behind the speaker, cutout B-roll,
 * the speaker, visuals over it, other B-roll, front cues (the hook card, in front of the
 * speaker, every visual and B-roll), captions on top.
 */
function passList(
  input: PassInput,
  speaker: SpeakerPass,
  extras: { visuals: ReturnType<typeof visualPasses>; emojis: EmojiPass | undefined },
): LayerPass[] {
  const { visuals, emojis } = extras;
  const { pages, layouts, hiddenRanges, whiteRanges } = input.captions;
  const broll = brollPasses(input);
  return [
    new FootagePass(input.surface),
    new CuePass(input.surface, input.cues, 'back'),
    ...(visuals === undefined ? [] : [visuals.behind]),
    ...broll.behind,
    speaker,
    ...(visuals === undefined ? [] : [new InFrontPass(input.surface, visuals.behind)]),
    ...(visuals === undefined ? [] : [visuals.front]),
    ...broll.front,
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
      ...(whiteRanges === undefined ? {} : { whiteRanges }),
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

function beforeDrawOf(
  input: PassInput,
  visuals: ReturnType<typeof visualPasses>,
): Pick<FramePasses, 'beforeDraw'> {
  const prepare = input.broll?.prepare;
  const clips = input.visuals?.clips !== undefined && visuals !== undefined;
  const stages = input.stages?.backdrops;
  if (prepare === undefined && !clips && stages === undefined) return {};
  return {
    beforeDraw: async (index) => {
      await loadClips(input, visuals, index);
      const atMs = frameStartMs(input.rate, index);
      await stages?.prepare(atMs);
      return prepare === undefined ? ok(true) : prepare(atMs);
    },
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

/** One frame: the transition first, then every pass, then an overlay render's flash wash. */
function drawer(
  input: PassInput,
  context: ReturnType<typeof contextFor>,
  passes: readonly LayerPass[],
): FramePasses['draw'] {
  return (frame, index) => {
    const plain = context(frame, index);
    const shown = input.transitions?.apply(frame, plain) ?? { frame, ctx: plain };
    for (const pass of passes) pass.render(shown.frame, shown.ctx);
    const wash = input.transitions?.wash?.(shown.ctx);
    if (wash !== undefined) input.surface.drawWash?.(wash);
  };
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
    brollCoverRanges: brollCoverRanges(input.broll?.placed ?? []),
    get emptySplitFrames() {
      return visuals?.front.emptySplitFrames ?? 0;
    },
    draw: drawer(input, context, passes),
    ...beforeDrawOf(input, visuals),
  };
}
