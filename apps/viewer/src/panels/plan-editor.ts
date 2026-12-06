import { el, panelTitle } from '../dom.js';

const DEBOUNCE_MS = 300;

interface PlanEditorOptions {
  readonly initialText: string;
  readonly onChange: (text: string) => void;
}

/** Mounted once (not re-rendered) so typing never loses focus or cursor position. */
export function mountPlanEditor(container: HTMLElement, options: PlanEditorOptions): void {
  const textarea = el('textarea', { className: 'plan-text' });
  textarea.value = options.initialText;
  textarea.spellcheck = false;
  textarea.setAttribute('aria-label', 'Edit plan JSON');
  let timer: ReturnType<typeof setTimeout> | undefined;
  textarea.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      options.onChange(textarea.value);
    }, DEBOUNCE_MS);
  });
  const reset = el('button', { text: 'Reset to example' });
  reset.type = 'button';
  reset.addEventListener('click', () => {
    textarea.value = options.initialText;
    options.onChange(textarea.value);
  });
  container.replaceChildren(
    el('div', { className: 'panel-head' }, [panelTitle('plan-title', 'Edit plan'), reset]),
    el('p', { className: 'muted', text: 'Edit the JSON; it re-validates 300 ms after you stop.' }),
    textarea,
  );
}
