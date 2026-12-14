// The start screen's "YouTube link" box: a link, an optional From/To range, Download and open.
// While a download runs the button is disabled; its progress and Cancel show in the analyze bar.
// The pure parts (linkRequest, downloading) live in link-open.ts so they test without a DOM.
import type { LinkRequest } from './link-jobs.js';
import { downloading, linkRequest } from './link-open.js';
import type { StudioState } from './store.js';
import { field, h, input } from './ui/dom.js';
import { textButton } from './ui/icons.js';

function rangeBox(): { element: HTMLElement; from: HTMLInputElement; to: HTMLInputElement } {
  const from = input({ placeholder: '12:30', 'aria-label': 'From', autocomplete: 'off' });
  const to = input({ placeholder: '12:30', 'aria-label': 'To', autocomplete: 'off' });
  const element = h('details', { class: 'story link-range' }, [
    h('summary', { text: 'Only part of it' }),
    h('div', { class: 'range-row' }, [field('From', from), field('To', to)]),
  ]);
  return { element, from, to };
}

export function linkForm(hooks: {
  readonly openLink: (req: LinkRequest) => void;
  readonly toast: (text: string) => void;
}) {
  const url = input({
    placeholder: 'https://youtu.be/…',
    'aria-label': 'YouTube link',
    autocomplete: 'off',
    spellcheck: false,
  });
  const submit = textButton('Download and open', () => undefined, 'primary');
  submit.type = 'submit';
  const range = rangeBox();
  const element = h('form', { class: 'open-form link-form' }, [
    field('YouTube link', url),
    range.element,
    submit,
  ]);
  element.addEventListener('submit', (e) => {
    e.preventDefault();
    const req = linkRequest({ url: url.value, from: range.from.value, to: range.to.value });
    if (req === undefined) hooks.toast('Paste a YouTube link first.');
    else hooks.openLink(req);
  });
  const render = (state: StudioState): void => {
    submit.disabled = downloading(state);
  };
  return { element, render };
}
