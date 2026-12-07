import type { CanvasSize, VizSpec } from '@reelsmith/schema';
import { fadeItem, type DisplayItem, type DisplayList } from '../domain/display-list.js';
import { motionAt, type Motion, type MotionTiming } from '../domain/motion.js';
import { itemBox } from '../domain/item-box.js';
import {
  bodyTextPx,
  boxesOverlap,
  contentBox,
  entryRisePx,
  minTextPx,
  plateBox,
  type Box,
} from '../domain/safe-area.js';
import type { FrameContext, VisualTemplate, VizIssue } from '../domain/template.js';
import type { VizTheme } from '../domain/theme.js';
import { findTemplate } from './templates.js';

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
}

const EMPTY: DisplayList = { items: [] };

function backdrop(request: VisualFrameRequest): DisplayItem[] {
  const { size, captionBox } = request;
  const { layout } = request.visual;
  if (layout === 'full-screen') {
    return [
      { kind: 'rect', x: 0, y: 0, width: size.width, height: size.height, fill: 'background' },
    ];
  }
  const plate = plateBox(layout, size, captionBox);
  if (plate === undefined) return [];
  const radius = Math.round(minTextPx(size) * 0.5);
  return [{ kind: 'rect', ...plate, fill: 'background', radius, opacity: 0.88 }];
}

interface ContextOptions {
  readonly request: VisualFrameRequest;
  readonly motion: Motion;
  readonly report: (issue: VizIssue) => void;
}

/** The frame context for a template, with the content box moved by the entry rise. */
export function frameContext(options: ContextOptions): FrameContext {
  const { request, motion } = options;
  const box: Box = contentBox(request.visual.layout, request.size, request.captionBox);
  const rise = Math.round((1 - motion.entry) * entryRisePx(request.size));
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

/** The template for a visual, when it exists and supports the visual's layout. */
function usableTemplate(visual: VizSpec): VisualTemplate | undefined {
  const template = findTemplate(visual.template);
  return template?.layouts.includes(visual.layout) === true ? template : undefined;
}

/** True when a template item reaches into the captions (it did not fit beside them). */
function reachesCaptions(items: readonly DisplayItem[], captionBox: Box | undefined): boolean {
  if (captionBox === undefined) return false;
  return items.some((item) => {
    const box = itemBox(item, 1.25);
    return box !== undefined && boxesOverlap(box, captionBox);
  });
}

/**
 * The display list for one visual at one output time. Pure, and never throws: an unknown
 * template, an unsupported layout, data that fails the slot schema, a time outside the
 * visual's active range, or content too big to fit beside the captions all give an empty list. Use validateVisual to see why.
 */
export function visualFrame(request: VisualFrameRequest): DisplayList {
  const template = usableTemplate(request.visual);
  const motion = motionAt(request, request.atMs);
  if (template === undefined || motion === undefined) return EMPTY;
  const ctx = frameContext({ request, motion, report: () => undefined });
  const content = template.frame(request.visual.data, ctx);
  if (content.length === 0 || reachesCaptions(content, request.captionBox)) return EMPTY;
  const items = [...backdrop(request), ...content];
  return { items: items.map((item) => fadeItem(item, motion.opacity)) };
}
