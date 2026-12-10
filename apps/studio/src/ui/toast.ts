// One toast at a time, bottom centre; springs up, fades after a few seconds.
import { animate } from 'motion';
import { watch, type Store } from '../store.js';
import { h } from './dom.js';
import { SPRING, prefersReducedMotion } from './motion.js';

const SHOW_MS = 3200;

export function createToast(store: Store): HTMLElement {
  const node = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite', hidden: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(
    store,
    (s) => s.toast,
    (toast) => {
      if (toast === undefined) return;
      node.textContent = toast.text;
      node.dataset['kind'] = toast.kind;
      node.hidden = false;
      animate(
        node,
        prefersReducedMotion() ? { opacity: [0, 1] } : { opacity: [0, 1], y: [16, 0] },
        SPRING,
      );
      clearTimeout(timer);
      timer = setTimeout(
        () => {
          void animate(
            node,
            { opacity: 0, y: prefersReducedMotion() ? 0 : 16 },
            { duration: 0.2 },
          ).then(() => {
            node.hidden = true;
          });
        },
        toast.kind === 'error' ? SHOW_MS * 2 : SHOW_MS,
      );
    },
  );
  return node;
}
