// The open card's error: what went wrong in one line, Try again, and the engine's text folded away.
import type { OpenFailure } from './open-failure.js';
import { h } from './ui/dom.js';
import { icon, textButton } from './ui/icons.js';

export function openErrorView(retry: () => void) {
  const title = h('p', { class: 'open-error-title' });
  const reason = h('p', { class: 'open-error-reason' });
  const lines = h('ul', { class: 'open-error-lines' });
  const details = h('details', { class: 'open-error-details' }, [
    h('summary', { text: 'Show details' }),
    lines,
  ]);
  const element = h('div', { class: 'open-error', role: 'alert', hidden: true }, [
    h('span', { class: 'open-error-icon', 'aria-hidden': 'true' }, [icon('alert', 18)]),
    h('div', { class: 'open-error-body' }, [
      title,
      reason,
      details,
      h('div', { class: 'btn-row' }, [textButton('Try again', retry)]),
    ]),
  ]);
  let shown: OpenFailure | undefined;
  const render = (failure: OpenFailure | undefined): void => {
    if (failure === shown) return;
    shown = failure;
    element.hidden = failure === undefined;
    if (failure === undefined) return;
    title.textContent = failure.title;
    reason.textContent = failure.reason;
    details.hidden = failure.details.length === 0;
    details.open = false;
    lines.replaceChildren(...failure.details.map((text) => h('li', { text })));
  };
  return { element, render };
}
