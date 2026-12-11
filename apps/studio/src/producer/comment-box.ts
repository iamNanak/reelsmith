// The comment box: anchored to the caption, graphic or span it is about, it grows out of that
// node (same path back), takes a plain-words comment and shows a rejection inline.
import { animate } from 'motion';
import type { Store } from '../store.js';
import { h } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { SPRING, prefersReducedMotion } from '../ui/motion.js';
import { commentAnchor, type CommentAnchor } from './comment-anchor.js';
import { sendComment, type CommentResult } from './producer-actions.js';
import { placeCommentBox } from './pure.js';

const SUGGESTIONS = ['cut this', 'make this bigger', 'add a whoosh here', 'emphasise', 'add zoom'];

let closeOpen: (() => void) | undefined;

function place(box: HTMLElement, node: HTMLElement | null): void {
  const anchor =
    node?.getBoundingClientRect() ??
    new DOMRect(window.innerWidth / 2, window.innerHeight / 2, 0, 0);
  const avoid = document.querySelector('.player-frame')?.getBoundingClientRect();
  const { left, top } = placeCommentBox({
    anchor,
    size: { width: box.offsetWidth, height: box.offsetHeight },
    viewport: { width: window.innerWidth, height: window.innerHeight },
    avoid,
  });
  box.style.left = `${String(left)}px`;
  box.style.top = `${String(top)}px`;
  const originX = Math.min(box.offsetWidth, Math.max(0, anchor.left + anchor.width / 2 - left));
  box.style.transformOrigin = `${String(originX)}px 100%`;
}

function chips(field: HTMLTextAreaElement): HTMLElement {
  return h(
    'div',
    { class: 'comment-chips' },
    SUGGESTIONS.map((text) => {
      const chip = h('button', { type: 'button', class: 'chip', text });
      chip.addEventListener('click', () => {
        field.value = text;
        field.focus();
      });
      return chip;
    }),
  );
}

function showOutcome(out: HTMLElement, result: CommentResult) {
  const details = result.details ?? [];
  const more = h('details', { class: 'comment-details' }, [
    h('summary', { text: 'Details' }),
    h(
      'ul',
      {},
      details.map((text) => h('li', { text })),
    ),
  ]);
  more.hidden = details.length === 0;
  out.replaceChildren(h('p', { text: result.message ?? 'That did not work.' }), more);
  out.hidden = false;
}

function form(store: Store, req: { anchor: CommentAnchor; close: () => void }): HTMLFormElement {
  const field = h('textarea', {
    class: 'input comment-input',
    rows: 2,
    placeholder: 'Tell the producer what to change…',
    'aria-label': `Comment on ${req.anchor.about}`,
  });
  const out = h('div', { class: 'comment-issue', role: 'alert', hidden: true });
  const send = textButton('Send', () => undefined, 'primary');
  send.type = 'submit';
  const node = h('form', { class: 'comment-form' }, [
    field,
    chips(field),
    out,
    h('div', { class: 'btn-row' }, [send, textButton('Cancel', req.close)]),
  ]);
  node.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = field.value.trim();
    if (text === '') return;
    send.disabled = true;
    void sendComment(store, { text, anchor: req.anchor }).then((result) => {
      send.disabled = false;
      if (result.ok) req.close();
      else showOutcome(out, result);
    });
  });
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      node.requestSubmit();
    }
  });
  return node;
}

export function openCommentBox(store: Store, anchor: CommentAnchor): void {
  closeOpen?.();
  const node = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(anchor.key)}"]`);
  const box = h('div', { class: 'popover comment-box', role: 'dialog', 'aria-label': 'Comment' });
  const reduced = prefersReducedMotion();
  const close = () => {
    closeOpen = undefined;
    document.removeEventListener('keydown', onKey, true);
    void animate(box, reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: 6 }, {
      duration: 0.14,
    }).then(() => {
      box.remove();
    });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  box.append(
    h('p', { class: 'menu-title', text: `Comment on ${anchor.about}` }),
    form(store, { anchor, close }),
  );
  document.body.append(box);
  place(box, node);
  animate(
    box,
    reduced ? { opacity: [0, 1] } : { opacity: [0, 1], scale: [0.85, 1], y: [6, 0] },
    reduced ? { duration: 0.12 } : SPRING,
  );
  closeOpen = close;
  document.addEventListener('keydown', onKey, true);
  box.querySelector('textarea')?.focus();
}

/** Opens the box for the selected item or words, or the word under the playhead. */
export function commentOnSelection(store: Store, playheadMs: number): void {
  const { plan, analysis, selection, selectedItem } = store.get();
  if (plan === undefined || analysis === undefined) return;
  const anchor = commentAnchor({ plan, analysis, selection, selectedItem }, playheadMs);
  if (anchor !== undefined) openCommentBox(store, anchor);
}
