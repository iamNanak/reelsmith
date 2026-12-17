import type { DisplayText } from './display-list.js';
import { estimateTextWidth } from './text-fit.js';

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** True for text the type entrance types out: anything with no digits (numbers count instead). */
export function isTypeable(item: DisplayText): boolean {
  return !/\d/u.test(item.text);
}

/** The first `ceil(p × clusters)` grapheme clusters, so a cluster is never shown in part. */
function visiblePart(text: string, p: number): string {
  const clusters = [...GRAPHEMES.segment(text)].map((s) => s.segment);
  return clusters.slice(0, Math.max(0, Math.ceil(p * clusters.length))).join('');
}

/** How far to move x so the shown part starts where the full line starts. */
function startShift(item: DisplayText, part: string): number {
  if (item.align === 'left') return 0;
  const { sizePx } = item.font;
  const gap = estimateTextWidth(item.text, sizePx) - estimateTextWidth(part, sizePx);
  return item.align === 'center' ? -gap / 2 : -gap;
}

/** The text typed out to progress `p`, its start edge fixed as it grows. */
export function typeText(item: DisplayText, p: number): DisplayText {
  const part = visiblePart(item.text, p);
  return { ...item, text: part, x: item.x + startShift(item, part) };
}
