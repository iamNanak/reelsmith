import { SPLIT_SEAM_PX, splitRow, type VizSpec } from '@reelsmith/schema';
import { isBleedPicture } from '../domain/bleed.js';
import { fadeItem, type DisplayItem, type DisplayList } from '../domain/display-list.js';
import { ease } from '../domain/easing.js';
import { applyEntrance, entranceMs, type EntranceName } from '../domain/entrances.js';
import { cutsHard } from '../domain/hard-cut.js';
import { itemBox } from '../domain/item-box.js';
import { motionAt, type Motion } from '../domain/motion.js';
import { entranceFor } from '../domain/motion-family.js';
import { boxesOverlap, layoutOn, minTextPx, plateBox, type Box } from '../domain/safe-area.js';
import { stageBackdrop } from '../domain/stage.js';
import type { VisualTemplate } from '../domain/template.js';
import { faceCircleBackdrop } from './face-circle-backdrop.js';
import { frameContext, type VisualFrameRequest } from './frame-context.js';
import { speakerPlacement, type SpeakerPlacement } from './speaker-placement.js';
import { findTemplate } from './templates.js';

export type { VisualFrameRequest } from './frame-context.js';

const EMPTY: DisplayList = { items: [] };
const NO_ROOM: DisplayList = { items: [], noRoom: true };

/** The opaque top half of a split, and the seam line where it meets the speaker. */
function splitBackdrop(request: VisualFrameRequest): DisplayItem[] {
  const { width } = request.size;
  const row = splitRow(request.size) ?? 0;
  const seamY = row - SPLIT_SEAM_PX / 2;
  return [
    { kind: 'rect', x: 0, y: 0, width, height: row, fill: 'background' },
    { kind: 'rect', x: 0, y: seamY, width, height: SPLIT_SEAM_PX, fill: 'accent' },
  ];
}

function backdrop(
  request: VisualFrameRequest,
  at: { template: VisualTemplate; movedPlate: Box | undefined },
): DisplayItem[] {
  const { size, captionBox } = request;
  const { layout } = request.visual;
  const movedPlate = at.movedPlate;
  if (layout === 'split') return splitBackdrop(request);
  if (layout === 'face-circle') return faceCircleBackdrop(request);
  if (layout === 'full-screen' && at.template.stage === true) return stageBackdrop(size);
  if (layout === 'full-screen') {
    return [
      { kind: 'rect', x: 0, y: 0, width: size.width, height: size.height, fill: 'background' },
    ];
  }
  const plate = movedPlate ?? plateBox(layout, size, captionBox);
  if (plate === undefined) return [];
  const radius = Math.round(minTextPx(size) * 0.5);
  return [{ kind: 'rect', ...plate, fill: 'background', radius, opacity: 0.88 }];
}

/** The template for a visual, when it exists and supports the visual's layout. */
function usableTemplate(visual: VizSpec): VisualTemplate | undefined {
  const template = findTemplate(visual.template);
  return template?.layouts.includes(visual.layout) === true ? template : undefined;
}

/** The request with the layout this canvas really uses (a split shows full-screen on 16:9, or under top captions). */
function onCanvas(request: VisualFrameRequest): VisualFrameRequest {
  const layout = layoutOn(request.visual.layout, request.size, request.captionBox);
  return layout === request.visual.layout
    ? request
    : { ...request, visual: { ...request.visual, layout } };
}

/** True when a template item reaches into the captions (it did not fit beside them). */
function reachesCaptions(items: readonly DisplayItem[], request: VisualFrameRequest): boolean {
  const { captionBox, size } = request;
  if (captionBox === undefined) return false;
  return items.some((item) => {
    // A full-bleed picture covers the frame on purpose, like the card's backdrop.
    if (isBleedPicture(item, request.visual.layout, size)) return false;
    const box = itemBox(item, 1.25);
    return box !== undefined && boxesOverlap(box, captionBox);
  });
}

/**
 * The display list for one visual at one output time. Pure, and never throws: an unknown
 * template, an unsupported layout, data that fails the slot schema, a time outside the
 * visual's active range, or content too big to fit beside the captions all give an empty list.
 * Use validateVisual to see why. A behind-speaker visual is placed clear of `speakerBoxes`,
 * and a lower-plate or behind-speaker one never covers `faceBox`: with no face-clear room it
 * gives an empty list marked `noRoom`, and render shows it as a split instead.
 * A split visual fills the top half with hard cuts on its words, and a face-circle fills the
 * frame above its speaker circle the same way; on a canvas that cannot show either it is drawn
 * as full-screen.
 */
export function visualFrame(asked: VisualFrameRequest): DisplayList {
  const request = onCanvas(asked);
  const hardCut = cutsHard(request.visual.layout);
  const template = usableTemplate(request.visual);
  const motion = motionAt({ ...request, hardCut }, request.atMs);
  if (template === undefined || motion === undefined) return EMPTY;
  const placement = speakerPlacement(template, request);
  if (placement !== undefined && 'noRoom' in placement) return NO_ROOM;
  return placed({ request, template, motion, placement });
}

interface Placed {
  readonly request: VisualFrameRequest;
  readonly template: VisualTemplate;
  readonly motion: Motion;
  readonly placement: Exclude<SpeakerPlacement, { noRoom: true }> | undefined;
}

/** The named entrance this visual uses; a split or face-circle cuts in hard and never gets one. */
function entranceOf(request: VisualFrameRequest): EntranceName | undefined {
  if (cutsHard(request.visual.layout)) return undefined;
  const { family } = request;
  return entranceFor({ data: request.visual.data, ...(family === undefined ? {} : { family }) });
}

interface Entering {
  readonly request: VisualFrameRequest;
  readonly motion: Motion;
  readonly entrance: EntranceName;
  readonly box: Box;
}

/** The content mid-entrance; a full-bleed picture keeps only the backdrop's fade, in place. */
function entered(content: readonly DisplayItem[], at: Entering): DisplayItem[] {
  const { request, motion, entrance: name, box } = at;
  const { localMs, durationMs } = motion;
  return content.map((item) =>
    isBleedPicture(item, request.visual.layout, request.size)
      ? item
      : (applyEntrance({ items: [item], name, localMs, durationMs, box })[0] ?? item),
  );
}

/**
 * The motion with its fade-out cut to the entrance's length when that is shorter, so a short
 * visual never leaves slower than it arrived. Only the opacity changes.
 */
function exitNoSlower(motion: Motion, entrance: EntranceName): Motion {
  const { timing, localMs, durationMs } = motion;
  const outMs = Math.min(timing.outMs, entranceMs(entrance, durationMs));
  if (outMs >= timing.outMs) return motion;
  const progress = Math.min(1, Math.max(0, (localMs - (durationMs - outMs)) / outMs));
  const exit = 1 - ease(timing.exit, progress);
  return { ...motion, opacity: Math.min(motion.entry, exit) };
}

/** The visual drawn in its box (its usual one, or where speakerPlacement moved it). */
function placed({ request, template, motion: arrived, placement }: Placed): DisplayList {
  const box = placement === undefined ? {} : { box: placement.box };
  const entrance = entranceOf(request);
  const motion = entrance === undefined ? arrived : exitNoSlower(arrived, entrance);
  const noRise = entrance !== undefined;
  const ctx = frameContext({ request, motion, report: () => undefined, ...box, noRise });
  const content = template.frame(request.visual.data, ctx);
  if (content.length === 0) return EMPTY;
  // A split's content sits in the top half, a face-circle's above its circle; the captions sit
  // on the speaker below (render lifts a face-circle's between the board and the circle).
  const split = cutsHard(request.visual.layout);
  // Checked on the settled content, so a mid-entrance scale never makes the visual blink out.
  if (!split && reachesCaptions(content, request)) return EMPTY;
  const entering =
    entrance === undefined
      ? content
      : entered(content, { request, motion, entrance, box: ctx.box });
  // The backdrop keeps today's fade; the entrance moves the content only.
  const items = [...backdrop(request, { template, movedPlate: placement?.plate }), ...entering].map(
    (item) => fadeItem(item, motion.opacity),
  );
  return placement?.inFront === true ? { items, inFront: true } : { items };
}
