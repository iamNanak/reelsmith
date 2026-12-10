import type { CaptionLayout } from './caption-layout.js';

/** Clear space kept between one line's lowest ink and the next line's highest. */
const INK_GAP_EM = 0.06;

/**
 * Baseline to baseline: the look's line height, grown only when a page's shaped ink (a
 * Devanagari headline and matras under a numeral line) would otherwise touch the next line.
 */
export function linePitchPx(layout: CaptionLayout, lineHeight: number): number {
  const base = Math.round(layout.fontPx * lineHeight);
  const ink = layout.lineInk ?? [];
  let need = 0;
  for (let i = 1; i < ink.length; i += 1) {
    need = Math.max(need, (ink[i - 1]?.below ?? 0) + (ink[i]?.above ?? 0));
  }
  if (need === 0) return base;
  return Math.max(base, Math.ceil(need + INK_GAP_EM * layout.fontPx));
}
