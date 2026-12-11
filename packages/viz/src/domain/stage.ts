import type { DisplayItem } from './display-list.js';

/**
 * The stage: a template that asks for it is drawn full-screen on a plain white page in dark
 * ink, with one yellow highlight, whatever the theme. Kept to this file so a designed stage
 * can replace it.
 */
export const STAGE_PAGE = '#ffffffff';
export const STAGE_INK = '#111111ff';
export const STAGE_HIGHLIGHT = '#ffd60aff';

export function stageBackdrop(size: { width: number; height: number }): DisplayItem[] {
  return [{ kind: 'rect', x: 0, y: 0, width: size.width, height: size.height, fill: STAGE_PAGE }];
}
