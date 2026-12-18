import { ok } from '@reelsmith/schema';
import { captionBoxFor } from '../domain/caption-box.js';
import { frameStartMs } from '../domain/frame-clock.js';
import type { Rect } from '../domain/geometry.js';
import { splitAt, splitBand, type SplitWindow } from '../domain/split-band.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { ContextFn, FramePasses, PassInput, VisualPair } from './frame-pass-types.js';
import { emojiPass, missingImagesOf } from './frame-passes-emoji.js';
import {
  faceCircleContext,
  faceCircleIssuesOf,
  faceCircleWindows,
  type FaceCircleWindow,
} from './face-circle-setup.js';
import { loadClips, warmOf } from './frame-warm.js';
import { splitWindows, type SplitCandidate } from './split-setup.js';
import { BrollPass, brollContextFor, brollCoverRanges } from './passes/broll-pass.js';
import { FaceCirclePass } from './passes/face-circle-pass.js';
import type { EmojiPass } from './passes/emoji-pass.js';
import { HookHeaderPass } from './passes/hook-header-pass.js';
import { FootagePass, SpeakerPass } from './passes/footage-passes.js';
import type { LayerPass, PassContext } from './passes/layer-pass.js';
import { CaptionPass, CuePass } from './passes/overlay-passes.js';
import { InFrontPass, VisualPass } from './passes/visual-pass.js';
import { settleFallbacks } from './visual-fallbacks.js';
import { withStage } from './stage-context.js';

export type { PassCue } from './passes/overlay-passes.js';
export type { PassStages } from './stage-context.js';
export type { FramePasses, PassEmojis, PassInput, PassVisuals } from './frame-pass-types.js';

function visualPasses(input: PassInput, captionBox: Rect | undefined): VisualPair {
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

/** The stage, then the face-circle on screen; without face-circles exactly as staged. */
function staged(
  input: PassInput,
  base: ContextFn,
  circles: readonly FaceCircleWindow[],
): ContextFn {
  const stage = withStage(input, base);
  if (circles.length === 0) return stage;
  const size = { width: input.surface.width, height: input.surface.height };
  return (frame, index) => faceCircleContext(circles, size, stage(frame, index));
}

/**
 * The pass context for one frame: the split band, else the camera view; the stage and the
 * face-circle on screen; B-roll when set.
 */
function contextFor(
  input: PassInput,
  windows: readonly SplitWindow[],
  circles: readonly FaceCircleWindow[],
) {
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
  const shown = staged(input, base, circles);
  // Without B-roll the context is exactly as before (no `broll` key at all).
  if (broll === undefined) return shown;
  const brollAt = brollContextFor(broll.placed);
  return (frame: RgbaFrame, index: number): PassContext => {
    const ctx = shown(frame, index);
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

/** The hook card's picture and number; undefined (no pass at all) without a header. */
function hookHeaderPass(input: PassInput): HookHeaderPass | undefined {
  const { hookHeader } = input;
  if (hookHeader === undefined) return undefined;
  const { surface, painter } = input;
  return new HookHeaderPass({ surface, painter, images: hookHeader.images, hook: hookHeader.hook });
}

interface PassExtras {
  readonly visuals: VisualPair;
  readonly emojis: EmojiPass | undefined;
  readonly header: HookHeaderPass | undefined;
  readonly caption: CaptionPass;
}

/**
 * The passes in paint order: footage, back cues, visuals behind the speaker, cutout B-roll,
 * the speaker, visuals over it, the speaker in a face-circle's disc, other B-roll, front cues
 * (the hook card, in front of the speaker, every visual and B-roll), the hook's picture and
 * number, emoji pops, captions on top.
 */
function passList(input: PassInput, speaker: SpeakerPass, extras: PassExtras): LayerPass[] {
  const { visuals, emojis, header, caption } = extras;
  const broll = brollPasses(input);
  return [
    new FootagePass(input.surface),
    new CuePass(input.surface, input.cues, 'back'),
    ...(visuals === undefined ? [] : [visuals.behind]),
    ...broll.behind,
    speaker,
    ...(visuals === undefined ? [] : [new InFrontPass(input.surface, visuals.behind)]),
    ...(visuals === undefined ? [] : [visuals.front, new FaceCirclePass(input.surface)]),
    ...broll.front,
    new CuePass(input.surface, input.cues, 'front'),
    ...(header === undefined ? [] : [header]),
    ...(emojis === undefined ? [] : [emojis]),
    caption,
  ];
}

/** The caption pass, drawn last (passList) and warmed by a draft range (frame-warm.ts). */
function captionPassOf(input: PassInput): CaptionPass {
  const { pages, layouts, hiddenRanges, whiteRanges } = input.captions;
  return new CaptionPass({
    surface: input.surface,
    painter: input.painter,
    pages,
    layouts,
    look: input.look,
    rate: input.rate,
    ...(hiddenRanges === undefined ? {} : { hiddenRanges }),
    ...(whiteRanges === undefined ? {} : { whiteRanges }),
  });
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

function beforeDrawOf(input: PassInput, visuals: VisualPair): Pick<FramePasses, 'beforeDraw'> {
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

function speakerPassOf(input: PassInput): SpeakerPass {
  return new SpeakerPass(input.surface, {
    maskReady: input.maskReady,
    skipOverOwnFootage: input.skipSpeakerOverOwnFootage,
  });
}

/** The split and face-circle windows of this canvas, once the caption box is known. */
function canvasWindows(
  input: PassInput,
  candidates: readonly SplitCandidate[],
  captionBox: Rect | undefined,
) {
  const size = { width: input.surface.width, height: input.surface.height };
  const scheduled = input.visuals?.scheduled ?? [];
  return {
    windows: splitWindows(candidates, size, captionBox),
    circles: faceCircleWindows(scheduled, size, captionBox?.y),
  };
}

/** Where the splits, face-circles and covering B-roll are on (back cues are hidden there). */
function rangesOf(
  input: PassInput,
  windows: readonly SplitWindow[],
  circles: readonly FaceCircleWindow[],
): Pick<FramePasses, 'splitRanges' | 'faceCircleRanges' | 'brollCoverRanges'> {
  return {
    splitRanges: windows.map((w) => w.range),
    faceCircleRanges: circles.map((w) => w.range),
    brollCoverRanges: brollCoverRanges(input.broll?.placed ?? []),
  };
}

export function createPasses(passInput: PassInput): FramePasses {
  const speaker = speakerPassOf(passInput);
  const captionBox = captionBoxFor(passInput.captions.layouts, passInput.look);
  const { input, candidates, fallbacks } = settled(passInput, captionBox);
  const visuals = visualPasses(input, captionBox);
  const { windows, circles } = canvasWindows(input, candidates, captionBox);
  const context = contextFor(input, windows, circles.windows);
  const emojis = emojiPass(input, captionBox);
  const caption = captionPassOf(input);
  const header = hookHeaderPass(input);
  const passes = passList(input, speaker, { visuals, emojis, header, caption });
  return {
    get emojiNoRoom() {
      return emojis?.noRoom ?? [];
    },
    get hookImageMissing() {
      return header?.missingImages ?? [];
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
    ...rangesOf(input, windows, circles.windows),
    get faceCircleIssues() {
      return faceCircleIssuesOf(circles.issues, visuals?.front.emptyFaceCircleFrames ?? 0);
    },
    get emptySplitFrames() {
      return visuals?.front.emptySplitFrames ?? 0;
    },
    draw: drawer(input, context, passes),
    ...beforeDrawOf(input, visuals),
    ...warmOf({ input, context, caption, visuals }),
  };
}
