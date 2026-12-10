import type { Rect, Size } from './geometry.js';

/**
 * How a frame's drawing steps are composited. Most frames change only a strip of rows (the
 * caption, sometimes a cue): those rows alone can go through a canvas as tall as the strip,
 * and every other row is the footage copied through. Anything that touches the whole frame
 * (a camera view, a split, a big layer) keeps the whole-frame path.
 */

/** One drawing step since the frame's footage (or clear), as the compositor recorded it. */
export type DrawStep =
  | { readonly kind: 'clear' }
  | { readonly kind: 'band' }
  | { readonly kind: 'frame' | 'masked'; readonly source: object; readonly scaled: boolean }
  | { readonly kind: 'layer' | 'image'; readonly box: Rect };

export type CompositePlan =
  | { readonly kind: 'footage' }
  | { readonly kind: 'band'; readonly top: number; readonly bottom: number }
  | { readonly kind: 'full' };

/**
 * Above this share of the rows the band is no cheaper than the whole frame: measured break-even
 * lies between 60 % and 75 % of the rows (render speed step 3 plan, F9).
 */
export const MAX_BAND_SHARE = 0.7;

const FULL: CompositePlan = { kind: 'full' };

/**
 * A later step the band can hold: a layer or an image (each drawn only inside its whole-pixel
 * box), or the speaker cut-out of the same unscaled frame (it changes no byte of its own opaque
 * footage outside the band).
 */
function bandable(step: DrawStep, source: object): boolean {
  if (step.kind === 'layer' || step.kind === 'image') return true;
  return step.kind === 'masked' && !step.scaled && step.source === source;
}

/**
 * Footage alone → `footage`; unscaled footage plus layers and images (and its own speaker)
 * within MAX_BAND_SHARE of the rows → `band` over their boxes' row union; anything else → `full`.
 */
export function planComposite(steps: readonly DrawStep[], height: number): CompositePlan {
  const [first, ...rest] = steps;
  if (first?.kind !== 'frame' || first.scaled) return FULL;
  let top = height;
  let bottom = 0;
  for (const step of rest) {
    if (!bandable(step, first.source)) return FULL;
    if (step.kind !== 'layer' && step.kind !== 'image') continue;
    top = Math.min(top, step.box.y);
    bottom = Math.max(bottom, step.box.y + step.box.height);
  }
  if (bottom <= top) return { kind: 'footage' };
  // The epsilon undoes float rounding: 0.7 × 1350 is 944.999…, and the limit is 945 rows.
  if (bottom - top > Math.floor(height * MAX_BAND_SHARE + 1e-9)) return FULL;
  return { kind: 'band', top, bottom };
}

/**
 * The whole pixels an image step can touch: `dest` (fractional edges count, since smoothing
 * blends into them) inside the clip and the surface. Undefined when nothing is left.
 */
export function imageBox(dest: Rect, clip: Rect | undefined, size: Size): Rect | undefined {
  const area = clip ?? { x: 0, y: 0, ...size };
  const left = Math.max(Math.floor(dest.x), area.x, 0);
  const top = Math.max(Math.floor(dest.y), area.y, 0);
  const right = Math.min(Math.ceil(dest.x + dest.width), area.x + area.width, size.width);
  const bottom = Math.min(Math.ceil(dest.y + dest.height), area.y + area.height, size.height);
  if (right <= left || bottom <= top) return undefined;
  return { x: left, y: top, width: right - left, height: bottom - top };
}
