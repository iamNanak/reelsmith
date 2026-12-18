import type {
  CanvasSize,
  EngineError,
  FrameRate,
  PlanIssue,
  Result,
  TimeRange,
} from '@reelsmith/schema';
import type { CaptionHiddenRanges } from '../domain/caption-hidden.js';
import type { CaptionLayout } from '../domain/caption-layout.js';
import type { CaptionPage } from '../domain/caption-pages.js';
import type { CaptionLook } from '../domain/caption-paint.js';
import type { Size } from '../domain/geometry.js';
import type { ClipFrames } from '../ports/clip-frames.port.js';
import type { DisplayListPainter, ImageSource } from '../ports/display-list-painter.port.js';
import type { EmojiFrameFn } from '../ports/emoji-frames.port.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import type { Surface } from '../ports/surface.port.js';
import type { VisualFrameFn } from '../ports/visual-frames.port.js';
import type { PlacedBroll } from './broll-place.js';
import type { CameraRig } from './camera-setup.js';
import type { ScheduledEmoji } from './emoji-setup.js';
import type { BrollArtLookup } from './passes/broll-pass.js';
import type { HookHeaderDraw } from './passes/hook-header-pass.js';
import type { PassContext } from './passes/layer-pass.js';
import type { PassCue } from './passes/overlay-passes.js';
import type { VisualPass } from './passes/visual-pass.js';
import type { SplitCandidate } from './split-setup.js';
import type { PassStages } from './stage-context.js';
import type { TransitionRig } from './transition-setup.js';
import type { VisualFallback } from './visual-fallbacks.js';
import type { ScheduledVisual } from './visual-setup.js';

/**
 * The frame passes' input and output shapes (frame-passes.ts builds them). Kept apart so the
 * helpers frame-passes.ts calls (frame-warm.ts, frame-passes-emoji.ts) can name them without an
 * import cycle.
 */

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
  /** The hook card's picture and number (motion item #13); absent creates no pass. */
  readonly hookHeader?: PassHookHeader;
}

export interface PassHookHeader {
  readonly hook: HookHeaderDraw;
  /** Resolves the picture's ref (`emoji:<code>` or the file's absolute path). */
  readonly images: ImageSource;
}

export interface PassEmojis {
  readonly frames: EmojiFrameFn;
  readonly images: ImageSource;
  readonly scheduled: readonly ScheduledEmoji[];
  /** "caption": each pop sits at the end of its word's caption line; absent: above the captions. */
  readonly placement?: 'caption';
}

export interface FramePasses {
  /**
   * Draws output frame `index` from its source frame: footage → back cues → visuals behind the
   * speaker → cutout B-roll → speaker → behind-speaker visuals with no room clear of the
   * speaker → other visuals → other B-roll (0014) → front cues (the hook card, decision 0013)
   * → the hook's picture and number → emoji pops → captions. Visuals are laid out clear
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
  /** Output ms a face-circle is on (back cues are hidden there); absent or empty for none. */
  readonly faceCircleRanges?: readonly TimeRange[];
  /**
   * This canvas's face-circle warnings (face-circle-setup.ts), with frames where viz drew nothing
   * behind the circle once they are drawn; absent or empty for none.
   */
  readonly faceCircleIssues?: readonly PlanIssue[];
  /** Words whose emoji pop found no spot clear of the face, so it was not drawn. */
  readonly emojiNoRoom: readonly number[];
  /** The hook picture's ref when it could not be found (the header drew without it). */
  readonly hookImageMissing?: readonly string[];
  /**
   * A draft range (render-range.ts): the frames outside `indices` (ascending) that must be warmed
   * first, so the drawn frames match the full render: each caption page's first scrim frame and
   * each video visual's first frame. Never called by a full render.
   */
  readonly warmIndices?: (indices: readonly number[]) => number[];
  /** Warms output frame `index` without drawing it: video visual readers, the page's scrim. */
  readonly warm?: (frame: RgbaFrame, index: number) => Promise<void>;
}

/** The two data-visual passes (behind and in front of the speaker); undefined without visuals. */
export type VisualPair = { readonly behind: VisualPass; readonly front: VisualPass } | undefined;

/** The pass context of output frame `index` (frame-passes.ts contextFor). */
export type ContextFn = (frame: RgbaFrame, index: number) => PassContext;
