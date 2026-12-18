import type { VizLayout } from './safe-area.js';

/**
 * True for the layouts that cut in and out hard on their words, with no named entrance, fade
 * or rise, because render cuts the footage at the same moments: split and face-circle.
 */
export function cutsHard(layout: VizLayout): boolean {
  return layout === 'split' || layout === 'face-circle';
}
