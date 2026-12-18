import type { CanvasSize } from '@reelsmith/schema';
import type { DisplayItem } from './display-list.js';
import { itemBox } from './item-box.js';
import type { VizLayout } from './safe-area.js';
import type { VizIssue } from './template.js';

// Follow-up: align the tall-frame safe margins (viz safe-area.ts) with appUiMargins(); moves every 9:16 render, so it belongs to a render task.

/** What the vertical apps cover with their own UI, as shares of the frame. */
export interface AppUiMargins {
  /** The top bar (tabs, search, live). */
  readonly top: number;
}

/** Split, face-circle and behind-speaker sit at the top of the frame by design; they are not checked. */
const TOP_ANCHORED: readonly VizLayout[] = ['split', 'face-circle', 'behind-speaker'];

/** The highest text top on the settled frame, or undefined when there is no text. */
function highestTextY(items: readonly DisplayItem[]): number | undefined {
  const tops = items
    .filter((item) => item.kind === 'text')
    .flatMap((item) => itemBox(item)?.y ?? []);
  return tops.length === 0 ? undefined : Math.min(...tops);
}

/**
 * VISUAL_UNDER_APP_UI: text on the settled frame of a full-screen or lower-plate visual starts
 * under the vertical apps' top bar. Shapes and pictures are not checked. A warning: the reel may
 * not be for those apps.
 */
export function appUiIssues(
  items: readonly DisplayItem[],
  frame: { layout: VizLayout; size: CanvasSize; appUi: AppUiMargins },
): VizIssue[] {
  if (TOP_ANCHORED.includes(frame.layout)) return [];
  const textY = highestTextY(items);
  const line = Math.round(frame.appUi.top * frame.size.height);
  if (textY === undefined || textY >= line) return [];
  const percent = Math.round(frame.appUi.top * 100);
  return [
    {
      severity: 'warning',
      code: 'VISUAL_UNDER_APP_UI',
      path: 'layout',
      message: `The visual's text starts at y ${String(Math.round(textY))}, above the ${String(percent)}% line (y ${String(line)}) of a ${String(frame.size.width)}x${String(frame.size.height)} frame, under the top bar of TikTok, Instagram Reels and YouTube Shorts.`,
      hint: `Shorten the content (fewer rows or items)${['lower-plate', 'top-card'].includes(frame.layout) ? '' : ', or use layout "lower-plate"'}; ignore this if the reel is not for these apps.`,
    },
  ];
}
