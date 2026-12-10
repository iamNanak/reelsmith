// UI motion on the `motion` library (MIT): critically damped springs, transform and opacity only,
// and a calm path under prefers-reduced-motion.
import { animate, type AnimationPlaybackControls, type DOMKeyframesDefinition } from 'motion';

/** Default: no bounce, ~0.35 s. */
export const SPRING = { type: 'spring', bounce: 0, visualDuration: 0.35 } as const;
/** After a flick or drag release only. */
export const SPRING_RELEASE = { type: 'spring', bounce: 0.18, visualDuration: 0.4 } as const;

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

export function prefersReducedMotion(): boolean {
  return reduced.matches;
}

/** Springs an element to keyframes; under reduced motion, a short cross-fade of the end state. */
export function springTo(
  node: Element,
  keyframes: DOMKeyframesDefinition,
  release = false,
): AnimationPlaybackControls {
  if (prefersReducedMotion()) {
    return animate(node, keyframes, { duration: 0.15, ease: 'linear' });
  }
  return animate(node, keyframes, release ? SPRING_RELEASE : SPRING);
}

/** Feedback on pointer-down (not on release): a small press scale that springs back. */
export function pressFeedback(node: HTMLElement): void {
  node.addEventListener('pointerdown', () => {
    if (prefersReducedMotion()) return;
    animate(node, { scale: 0.94 }, { type: 'spring', bounce: 0, visualDuration: 0.12 });
  });
  const release = () => {
    if (prefersReducedMotion()) return;
    animate(node, { scale: 1 }, SPRING_RELEASE);
  };
  node.addEventListener('pointerup', release);
  node.addEventListener('pointerleave', release);
}

/** Panels enter and leave along the same path, from their trigger's side. */
export function enterFrom(node: HTMLElement, fromX: number): void {
  if (prefersReducedMotion()) {
    animate(node, { opacity: [0, 1] }, { duration: 0.15 });
    return;
  }
  animate(node, { opacity: [0, 1], x: [fromX, 0] }, SPRING);
}

/** A number that counts toward its target with a spring (for the render percent). */
export function springNumber(onUpdate: (value: number) => void) {
  let current = 0;
  let controls: AnimationPlaybackControls | undefined;
  return (target: number) => {
    controls?.stop();
    if (prefersReducedMotion()) {
      current = target;
      onUpdate(target);
      return;
    }
    controls = animate(current, target, {
      ...SPRING,
      onUpdate: (value: number) => {
        current = value;
        onUpdate(value);
      },
    });
  };
}
