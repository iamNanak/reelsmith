import type { DisplayItem } from './display-list.js';

/**
 * The stage: a template that asks for it is drawn, full-screen, over the speaker's own frame
 * heavily blurred and darkened instead of a solid fill. Render resolves this image ref to the
 * blurred frame; any other painter just misses the image and shows the dark scrim.
 */
export const STAGE_BACKDROP_REF = 'reelsmith:stage-backdrop';

/** How dark the scrim over the blurred frame is (0xb3 ≈ 70%): white text reads on any footage. */
const SCRIM = '#000000b3';

export function stageBackdrop(size: { width: number; height: number }): DisplayItem[] {
  const whole = { x: 0, y: 0, width: size.width, height: size.height };
  return [
    { kind: 'image', ref: STAGE_BACKDROP_REF, ...whole },
    { kind: 'rect', ...whole, fill: SCRIM },
  ];
}
