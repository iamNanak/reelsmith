import type { CanvasSize, VizSpec } from '@reelsmith/schema';
import { fadeItem, type DisplayItem, type DisplayList } from '../domain/display-list.js';
import { motionAt, type Motion, type MotionTiming } from '../domain/motion.js';
import { bodyTextPx, contentBox, minTextPx, plateBox, type Box } from '../domain/safe-area.js';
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
}

const EMPTY: DisplayList = { items: [] };

/** How far below its place a visual starts its entry, as a share of the frame height. */
const RISE_SHARE = 0.03;

function backdrop(layout: VizSpec['layout'], size: CanvasSize): DisplayItem[] {
  if (layout === 'full-screen') {
    return [
      { kind: 'rect', x: 0, y: 0, width: size.width, height: size.height, fill: 'background' },
    ];
  }
  const plate = plateBox(layout, size);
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
  const box: Box = contentBox(request.visual.layout, request.size);
  const rise = Math.round((1 - motion.entry) * request.size.height * RISE_SHARE);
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
export function usableTemplate(visual: VizSpec): VisualTemplate | undefined {
  const template = findTemplate(visual.template);
  return template?.layouts.includes(visual.layout) === true ? template : undefined;
}

/**
 * The display list for one visual at one output time. Pure, and never throws: an unknown
 * template, an unsupported layout, data that fails the slot schema or a time outside the
 * visual's active range all give an empty list. Use validateVisual to see why.
 */
export function visualFrame(request: VisualFrameRequest): DisplayList {
  const template = usableTemplate(request.visual);
  const motion = motionAt(request, request.atMs);
  if (template === undefined || motion === undefined) return EMPTY;
  const ctx = frameContext({ request, motion, report: () => undefined });
  const content = template.frame(request.visual.data, ctx);
  if (content.length === 0) return EMPTY;
  const items = [...backdrop(request.visual.layout, request.size), ...content];
  return { items: items.map((item) => fadeItem(item, motion.opacity)) };
}
