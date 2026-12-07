import type { DisplayItem } from '../domain/display-list.js';
import { itemBox } from '../domain/item-box.js';
import {
  boxContains,
  boxesOverlap,
  captionGapPx,
  contentBox,
  safeBox,
  visualArea,
  type Box,
} from '../domain/safe-area.js';
import { growBox, roomBeside } from '../domain/speaker-room.js';
import type { VisualTemplate } from '../domain/template.js';
import { frameContext, SETTLED, type VisualFrameRequest } from './frame-context.js';

/** Where a behind-speaker visual goes when render says where the speaker is. */
export interface SpeakerPlacement {
  readonly box: Box;
  /** No room clear of the speaker kept it readable: draw it in front of the speaker. */
  readonly inFront: boolean;
}

/** Room narrower than this share of the safe box is not tried. */
const MIN_WIDTH_SHARE = 0.3;

interface Settled {
  readonly items: readonly DisplayItem[];
  /** It reported no problem and stayed inside the box. */
  readonly fits: boolean;
}

/** The settled frame laid out in `box`. */
function settledIn(template: VisualTemplate, request: VisualFrameRequest, box: Box): Settled {
  let problems = 0;
  const report = (): void => {
    problems += 1;
  };
  const ctx = frameContext({ request, motion: SETTLED, report, box });
  const items = template.frame(request.visual.data, ctx);
  const inside = items.every((item) => {
    const bounds = itemBox(item);
    return bounds === undefined || boxContains(box, bounds);
  });
  return { items, fits: items.length > 0 && problems === 0 && inside };
}

/** True when nothing drawn reaches a speaker box (paths count as their whole box). */
function clearOfSpeakers(items: readonly DisplayItem[], box: Box, keepOut: readonly Box[]) {
  const hasPath = items.some((item) => item.kind === 'path');
  const drawn = hasPath ? [box] : items.flatMap((item) => itemBox(item) ?? []);
  return drawn.every((bounds) => !keepOut.some((speaker) => boxesOverlap(bounds, speaker)));
}

function choose(
  template: VisualTemplate,
  request: VisualFrameRequest,
): SpeakerPlacement | undefined {
  const { size, captionBox, visual } = request;
  const speakers = request.speakerBoxes ?? [];
  const gap = captionGapPx(size);
  const preferred = contentBox(visual.layout, size, captionBox);
  const usual = settledIn(template, request, preferred).items;
  const keepOut = speakers.map((box) => growBox(box, gap));
  if (clearOfSpeakers(usual, preferred, keepOut)) return undefined;
  const minWidth = safeBox(size).width * MIN_WIDTH_SHARE;
  const room = roomBeside(visualArea(size, captionBox), speakers, gap).filter(
    (box) => box.width >= minWidth,
  );
  const box = room.find((candidate) => settledIn(template, request, candidate).fits);
  return box === undefined ? { box: preferred, inFront: true } : { box, inFront: false };
}

/** Placements are the same on every frame of a visual; keep the last few. */
const cache = new Map<string, SpeakerPlacement | undefined>();
const CACHE_SIZE = 32;

/**
 * Where a behind-speaker visual goes so the speaker does not hide it: its usual box when the
 * speaker is clear of it, else the largest room beside or above the speaker where the settled
 * frame fits and stays readable, else its usual box drawn in front. Undefined (the usual
 * layout) for other layouts or when render does not say where the speaker is.
 */
export function speakerPlacement(
  template: VisualTemplate,
  request: VisualFrameRequest,
): SpeakerPlacement | undefined {
  if (request.visual.layout !== 'behind-speaker') return undefined;
  if ((request.speakerBoxes ?? []).length === 0) return undefined;
  const { visual, theme, size, captionBox, speakerBoxes } = request;
  const key = JSON.stringify({ visual, theme, size, captionBox, speakerBoxes });
  if (cache.has(key)) return cache.get(key);
  const placement = choose(template, request);
  if (cache.size >= CACHE_SIZE) cache.clear();
  cache.set(key, placement);
  return placement;
}
