import type { VizSpec } from '@reelsmith/schema';
import { fadeItem, type DisplayItem, type DisplayList } from '../domain/display-list.js';
import { itemBox } from '../domain/item-box.js';
import { motionAt } from '../domain/motion.js';
import { boxesOverlap, minTextPx, plateBox, type Box } from '../domain/safe-area.js';
import type { VisualTemplate } from '../domain/template.js';
import { frameContext, type VisualFrameRequest } from './frame-context.js';
import { speakerPlacement } from './speaker-placement.js';
import { findTemplate } from './templates.js';

export { frameContext, type VisualFrameRequest } from './frame-context.js';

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
 * visual's active range, or content too big to fit beside the captions all give an empty list.
 * Use validateVisual to see why. A behind-speaker visual is placed clear of `speakerBoxes`.
 */
export function visualFrame(request: VisualFrameRequest): DisplayList {
  const template = usableTemplate(request.visual);
  const motion = motionAt(request, request.atMs);
  if (template === undefined || motion === undefined) return EMPTY;
  const placement = speakerPlacement(template, request);
  const box = placement === undefined ? {} : { box: placement.box };
  const ctx = frameContext({ request, motion, report: () => undefined, ...box });
  const content = template.frame(request.visual.data, ctx);
  if (content.length === 0 || reachesCaptions(content, request.captionBox)) return EMPTY;
  const items = [...backdrop(request), ...content].map((item) => fadeItem(item, motion.opacity));
  return placement?.inFront === true ? { items, inFront: true } : { items };
}
