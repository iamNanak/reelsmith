import type { CanvasSize, VizSpec } from '@reelsmith/schema';
import type { Motion, MotionTiming } from '../domain/motion.js';
import type { MotionFamily } from '../domain/motion-family.js';
import { motionTiming } from '../domain/motion-timing.js';
import { bodyTextPx, contentBox, entryRisePx, minTextPx, type Box } from '../domain/safe-area.js';
import type { FrameContext, VizIssue } from '../domain/template.js';
import type { VizTheme } from '../domain/theme.js';

/** What render passes for every visual on every frame. */
export interface VisualFrameRequest extends MotionTiming {
  /** A Visual (or VizSpec) from the plan. */
  readonly visual: VizSpec;
  readonly theme: VizTheme;
  /** Output canvas size, from canvasSize(). */
  readonly size: CanvasSize;
  /** Output ms from the start of the reel. */
  readonly atMs: number;
  /**
   * Where captions sit on this canvas, in canvas pixels. The visual keeps clear of it; a
   * full-screen card still covers the frame, and render draws the captions on top.
   */
  readonly captionBox?: Box;
  /**
   * Where the speaker is over this visual's time on screen, in canvas pixels (from the face
   * track). A behind-speaker visual is placed clear of them, or drawn in front when it cannot.
   */
  readonly speakerBoxes?: readonly Box[];
  /** The speaker's head (face with hair room), in canvas pixels: no visual ever covers it. */
  readonly faceBox?: Box;
  /**
   * The reel's motion family (style slot `motion.family`): every visual enters with its named
   * entrance instead of the gentle rise. Absent: today's rise and fade.
   */
  readonly family?: MotionFamily;
}

/** The last frame before the fade-out: values settled and every part on screen. */
export const SETTLED: Motion = {
  localMs: 10_000,
  durationMs: 10_300,
  settleMs: 1_000,
  exitStartMs: 10_000,
  entry: 1,
  opacity: 1,
  value: 1,
  timing: motionTiming('overlay-graphic'),
};

interface ContextOptions {
  readonly request: VisualFrameRequest;
  readonly motion: Motion;
  readonly report: (issue: VizIssue) => void;
  /** Lay out in this box instead of the placement's own. */
  readonly box?: Box;
  /** A named entrance moves the content instead: the box stays put (no entry rise). */
  readonly noRise?: boolean;
}

/** The frame context for a template, with the content box moved by the entry rise. */
export function frameContext(options: ContextOptions): FrameContext {
  const { request, motion } = options;
  const box = options.box ?? contentBox(request.visual.layout, request.size, request.captionBox);
  const rise =
    options.noRise === true ? 0 : Math.round((1 - motion.entry) * entryRisePx(request.size));
  return {
    box: { ...box, y: box.y + rise },
    size: request.size,
    layout: request.visual.layout,
    theme: request.theme,
    motion,
    minTextPx: minTextPx(request.size),
    bodyPx: bodyTextPx(request.size),
    report: options.report,
  };
}
