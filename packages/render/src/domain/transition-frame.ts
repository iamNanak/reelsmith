import type { Rect } from './geometry.js';
import type { TransitionLook } from './transition-look.js';
import { blendTowards, boxBlur, glitch, shiftX, type Pixels } from './transition-pixels.js';

/** The frame's pixels with the look's pixel steps applied (zoom is a view change, not here). */
export function transitionPixels(frame: Pixels, look: TransitionLook): Uint8Array {
  let data = frame.data;
  const at = (next: Uint8Array): Pixels => ({
    width: frame.width,
    height: frame.height,
    data: next,
  });
  if (look.shiftPx !== undefined && look.shiftPx !== 0) data = shiftX(at(data), look.shiftPx);
  if (look.glitch !== undefined) data = glitch(at(data), look.glitch);
  if (look.blur !== undefined && (look.blur.x > 0 || look.blur.y > 0))
    data = boxBlur(at(data), look.blur);
  if (look.flash !== undefined && look.flash.amount > 0) {
    data = blendTowards(at(data), look.flash.colour, look.flash.amount);
  }
  return data;
}

/** The camera view scaled about its centre (the whole frame when there is no view). */
export function zoomedView(
  view: Rect | undefined,
  frame: { width: number; height: number },
  zoom: number,
): Rect | undefined {
  if (zoom <= 1) return view;
  const base = view ?? { x: 0, y: 0, width: frame.width, height: frame.height };
  const width = base.width / zoom;
  const height = base.height / zoom;
  return {
    x: base.x + (base.width - width) / 2,
    y: base.y + (base.height - height) / 2,
    width,
    height,
  };
}
