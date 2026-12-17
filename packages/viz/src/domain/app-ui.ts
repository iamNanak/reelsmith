import type { CanvasSize } from '@reelsmith/schema';
import { isBleedPicture } from './bleed.js';
import type { DisplayItem } from './display-list.js';
import { itemBox } from './item-box.js';
import type { VizLayout } from './safe-area.js';
import type { VizIssue } from './template.js';

/** What the vertical apps cover with their own UI, as shares of the frame. */
export interface AppUiMargins {
  /** The top bar (tabs, search, live). */
  readonly top: number;
  /** The like, comment and share column. */
  readonly right: number;
}

/** The app UI parts the content items reach under, in reading order. */
function coveredParts(
  items: readonly DisplayItem[],
  frame: { layout: VizLayout; size: CanvasSize; appUi: AppUiMargins },
): string[] {
  const { size, appUi } = frame;
  const boxes = items
    .filter((item) => !isBleedPicture(item, frame.layout, size))
    .flatMap((item) => itemBox(item) ?? []);
  const topY = appUi.top * size.height;
  const rightX = (1 - appUi.right) * size.width;
  return [
    boxes.some((box) => box.y < topY) ? 'the top bar' : undefined,
    boxes.some((box) => box.x + box.width > rightX) ? 'the like and share column' : undefined,
  ].filter((part) => part !== undefined);
}

/**
 * VISUAL_UNDER_APP_UI: the settled content of a visual (not its full-bleed pictures or ground)
 * reaches under the vertical apps' top bar or like and share column. A warning: the reel may
 * not be for those apps.
 */
export function appUiIssues(
  items: readonly DisplayItem[],
  frame: { layout: VizLayout; size: CanvasSize; appUi: AppUiMargins },
): VizIssue[] {
  const parts = coveredParts(items, frame);
  if (parts.length === 0) return [];
  const { width, height } = frame.size;
  const right = parts.includes('the like and share column');
  return [
    {
      severity: 'warning',
      code: 'VISUAL_UNDER_APP_UI',
      path: 'layout',
      message: `Part of the visual sits under the app's own UI on a ${String(width)}x${String(height)} frame (${parts.join(', ')}) on TikTok, Instagram Reels and YouTube Shorts.`,
      hint: `Use layout "lower-plate" or a layout lower in the frame${right ? ', and shorter text so it keeps clear of the right edge' : ''}, or ignore this if the reel is not for these apps.`,
    },
  ];
}
