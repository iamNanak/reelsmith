// A small menu anchored to its trigger: it grows out of the trigger and shrinks back into it
// (the same path both ways). Escape or a click outside closes it.
import { animate } from 'motion';
import { h } from './dom.js';
import { SPRING, prefersReducedMotion } from './motion.js';

let closeCurrent: (() => void) | undefined;

export function closePopover(): void {
  closeCurrent?.();
}

/** Above the anchor, centred on it, kept on screen; grows from the anchor's centre. */
function position(pop: HTMLElement, anchor: HTMLElement): void {
  const box = anchor.getBoundingClientRect();
  const width = pop.offsetWidth;
  const left = Math.min(
    window.innerWidth - width - 8,
    Math.max(8, box.left + box.width / 2 - width / 2),
  );
  pop.style.left = `${String(left)}px`;
  pop.style.top = `${String(Math.max(8, box.top - pop.offsetHeight - 8))}px`;
  pop.style.transformOrigin = `${String(box.left + box.width / 2 - left)}px 100%`;
}

const ENTER = { opacity: [0, 1], scale: [0.85, 1], y: [6, 0] };
const LEAVE = { opacity: 0, scale: 0.85, y: 6 };

export function openPopover(
  anchor: HTMLElement,
  content: readonly HTMLElement[],
  label: string,
): void {
  closePopover();
  const pop = h('div', { class: 'popover', role: 'menu', 'aria-label': label }, content);
  document.body.append(pop);
  position(pop, anchor);
  const reduced = prefersReducedMotion();
  animate(pop, reduced ? { opacity: [0, 1] } : ENTER, reduced ? { duration: 0.12 } : SPRING);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  const onDown = (e: PointerEvent) => {
    if (!pop.contains(e.target as Node)) close();
  };
  const close = () => {
    closeCurrent = undefined;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onDown, true);
    void animate(pop, reduced ? { opacity: 0 } : LEAVE, { duration: 0.14 }).then(() => {
      pop.remove();
    });
  };
  closeCurrent = close;
  document.addEventListener('keydown', onKey, true);
  setTimeout(() => {
    document.addEventListener('pointerdown', onDown, true);
  }, 0);
  pop.querySelector<HTMLElement>('button')?.focus();
}

export function menuItem(label: string, run: () => void, hint?: string): HTMLButtonElement {
  const button = h('button', { type: 'button', class: 'menu-item', role: 'menuitem' }, [
    h('span', { text: label }),
    hint === undefined ? null : h('kbd', { text: hint }),
  ]);
  button.addEventListener('click', () => {
    closePopover();
    run();
  });
  return button;
}
