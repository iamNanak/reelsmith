import type { Size } from './geometry.js';
import type { GlitchLook } from './transition-pixels.js';
import type { ActiveTransition } from './transition-schedule.js';

/** What one transition frame does to the footage; absent parts do nothing. */
export interface TransitionLook {
  readonly flash?: { readonly colour: readonly [number, number, number]; readonly amount: number };
  readonly blur?: { readonly x: number; readonly y: number };
  /** Picture moved this many px right (negative: left). */
  readonly shiftPx?: number;
  /** Scale of the camera view about its centre, ≥ 1. */
  readonly zoom?: number;
  readonly glitch?: GlitchLook;
}

const WHITE = [255, 255, 255] as const;
const BLACK = [0, 0, 0] as const;
const GLITCH_BANDS = 5;

/** A small deterministic hash in 0–1, so glitch bands differ per transition and frame. */
function unit(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function glitchLook(active: ActiveTransition, size: Size, t: number): GlitchLook | undefined {
  if (t < 0.4) return undefined;
  const step = Math.round(active.phase * active.transition.halfFrames);
  const seed = active.transition.ordinal * 101 + step * 7;
  const bands = Array.from({ length: GLITCH_BANDS }, (_, i) => {
    const height = Math.round(size.height * (0.03 + 0.06 * unit(seed + i * 3 + 1)));
    const y = Math.round((size.height - height) * unit(seed + i * 3 + 2));
    const dx = Math.round(size.width * 0.08 * t * (unit(seed + i * 3 + 3) - 0.5) * 2);
    return { y, height, dx };
  });
  return { splitPx: Math.round(size.width * 0.015 * t), bands };
}

/**
 * The look of one transition frame. `t` is 1 at the cut and falls to 0 at either end, so the
 * outgoing shot builds into the cut and the incoming one settles out of it.
 */
export function transitionLook(active: ActiveTransition, size: Size): TransitionLook {
  const t = Math.max(0, 1 - Math.abs(active.phase));
  const w = size.width;
  switch (active.transition.kind) {
    case 'flash-white':
      return { flash: { colour: WHITE, amount: Math.min(1, 1.1 * t ** 1.5) } };
    case 'flash-black':
      return { flash: { colour: BLACK, amount: Math.min(1, 1.15 * t) } };
    case 'blur': {
      const radius = Math.round(0.035 * w * t ** 1.2);
      return { blur: { x: radius, y: radius } };
    }
    case 'push': {
      const direction = active.phase < 0 ? -1 : 1;
      return {
        shiftPx: Math.round(direction * 0.45 * w * t * t),
        blur: { x: Math.round(0.06 * w * t), y: 0 },
      };
    }
    case 'zoom-through': {
      const radius = Math.round(0.02 * w * t);
      return { zoom: 1 + 0.5 * t * t, blur: { x: radius, y: radius } };
    }
    case 'glitch': {
      const look = glitchLook(active, size, t);
      return look === undefined ? {} : { glitch: look };
    }
  }
}
